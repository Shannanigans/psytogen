// A browser sends its cookie whatever page made the request, so a cookie from an origin not trusted
// is not honoured. A request with no `Origin`, or a bearer with no cookie, is no browser's.

import {
	describeFailure,
	ipOf,
	JournalStore,
	runService,
} from "@psytogen/flow";
import { fromOtherSite, readOnce } from "@psytogen/runtime";
import { Effect } from "effect";
import type { FastifyReply, FastifyRequest } from "fastify";
import { callingOf, flowStore } from "../../providers/offers/offers.ts";
import { headersOf } from "../../providers/offers/request.ts";
import type { Sessions } from "../../providers/procedures/trpc.ts";
import { type Auth, trustedOrigins } from "./auth.ts";
import { dayOf } from "./day.ts";
import { hashOf } from "./keys.ts";
import { type Holder, holderOf } from "./repository.ts";
import { markActive } from "./services/markActive.ts";

const SAFE = ["GET", "HEAD", "OPTIONS"];

const SHOWN = 200;

async function fromKey(headers: Headers): Promise<Holder | null | undefined> {
	if (headers.has("cookie")) return undefined;
	const authorization = headers.get("authorization");
	if (authorization === null || !authorization.startsWith("Bearer ")) {
		return undefined;
	}
	const key = authorization.slice("Bearer ".length);
	let store: ReturnType<typeof flowStore>;
	try {
		store = flowStore();
	} catch {
		return null;
	}
	const holder = await Effect.runPromise(
		holderOf(hashOf(key)).pipe(Effect.provideService(JournalStore, store)),
	);
	return holder ?? null;
}

type Read = {
	readonly id: string;
	readonly role?: string | null | undefined;
	readonly lastActive?: Date | string | null | undefined;
};

async function active(request: FastifyRequest, user: Read) {
	const { id, role = null, lastActive } = user;
	const session = { user: { id, role } };
	if (lastActive && dayOf(new Date(lastActive)) >= dayOf(new Date()))
		return session;
	try {
		await Effect.runPromise(
			runService(
				markActive,
				{},
				callingOf("http", session, ipOf(request)),
				flowStore(),
			),
		);
	} catch (error) {
		process.stderr.write(
			`auth: the day user ${id} was last active is not kept, and is tried again at their next request: ${describeFailure(error)}\n`,
		);
	}
	return session;
}

const sentByAnotherSite = (request: FastifyRequest): boolean =>
	fromOtherSite(
		request,
		(from) => from !== undefined && trustedOrigins().includes(from),
	);

export async function keepDayOf(
	request: FastifyRequest,
	user: Read,
): Promise<void> {
	if (!sentByAnotherSite(request)) await active(request, user);
}

const renewed = new WeakMap<FastifyRequest, readonly string[]>();

/** Not transformed: a proxy that compresses a follow's stream holds its events. */
const KEPT_NOWHERE = "no-store, no-transform";

/** A shared cache that kept an answer with a session's cookie would hand the session to whoever asks next. */
export const unshared = (cacheControl: string): string =>
	/(?:^|,)\s*(?:private|no-store)\s*(?:,|$)/i.test(cacheControl)
		? cacheControl
		: KEPT_NOWHERE;

const nameOf = (cookie: string): string => cookie.split("=", 1)[0] ?? "";

export async function sendRenewed(
	request: FastifyRequest,
	reply: FastifyReply,
	payload: unknown,
): Promise<unknown> {
	const cookies = renewed.get(request);
	if (cookies === undefined) return payload;
	renewed.delete(request);
	const own = [reply.getHeader("set-cookie") ?? []].flat().map(String);
	const set = new Set(own.map(nameOf));
	const sent = cookies.filter((cookie) => !set.has(nameOf(cookie)));
	reply.removeHeader("set-cookie").header("set-cookie", [...sent, ...own]);
	// Fastify puts a Response's own headers on the reply after this hook, and
	// those of one fetched cannot be changed.
	const answer =
		payload instanceof Response ? new Response(payload.body, payload) : payload;
	const later = answer instanceof Response ? answer.headers : undefined;
	const cache = later?.get("cache-control") ?? reply.getHeader("cache-control");
	reply.header("cache-control", unshared(String(cache ?? "")));
	later?.delete("cache-control");
	return answer;
}

export function sessionsOf(auth: Pick<Auth, "api">): Sessions {
	return {
		getSession: readOnce(async (request: FastifyRequest) => {
			const headers = headersOf(request.headers);
			const origin = headers.get("origin");
			if (
				!SAFE.includes(request.method.toUpperCase()) &&
				headers.has("cookie") &&
				origin !== null &&
				(origin === "null" || !trustedOrigins().includes(origin))
			) {
				process.stderr.write(
					`auth: the session cookie on ${request.method} ${request.url.split("?")[0] ?? ""} is not honoured: the origin ${origin.slice(0, SHOWN)} is not trusted; list it in BETTER_AUTH_TRUSTED_ORIGINS\n`,
				);
				return null;
			}
			const opened =
				request.is404 && headers.get("sec-fetch-dest") === "document";
			if (headers.has("cookie") && !opened && sentByAnotherSite(request))
				return null;
			const held = await fromKey(headers);
			if (held === null) return null;
			if (held !== undefined) return active(request, held);
			const { headers: answer, response: found } = await auth.api.getSession({
				headers,
				returnHeaders: true,
			});
			if (found === null) return null;
			const cookies = answer.getSetCookie();
			if (cookies.length > 0) renewed.set(request, cookies);
			return active(request, found.user);
		}),
	};
}
