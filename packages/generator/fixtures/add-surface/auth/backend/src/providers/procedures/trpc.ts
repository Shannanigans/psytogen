import { type Address, ipOf } from "@psytogen/flow";
import {
	type CountedSessions,
	type FollowHeld,
	TooManyRequests,
	wordsOf,
} from "@psytogen/runtime";
import { initTRPC, TRPCError } from "@trpc/server";
import type { CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import type { FastifyRequest } from "fastify";
import { environment } from "../env/env.ts";

export type Session = {
	readonly user: {
		readonly id: string;
		readonly role?: string | null | undefined;
	};
} | null;

export interface Sessions {
	getSession(request: FastifyRequest): Promise<Session>;
}

// Declared here, not in Auth's `hooks.ts`: a client's typecheck compiles the
// router's graph from source, and this file is in it.
declare module "fastify" {
	interface FastifyInstance {
		sessions: Sessions &
			Partial<Pick<CountedSessions<FastifyRequest, Session>, "hold">>;
		countPassedOn(scope: FastifyInstance): void;
	}
}

export const NO_SESSIONS: Sessions = { getSession: async () => null };

export interface Follow extends FollowHeld {
	readonly drop: () => void;
}

export interface Context {
	readonly session: Session;
	readonly ip: Address;
	readonly source?: "page" | undefined;
	readonly signIn?: boolean | undefined;
	readonly hold?: (() => Follow) | undefined;
}

export async function createContext({
	req,
}: CreateFastifyContextOptions): Promise<Context> {
	const { hold } = req.server.sessions;
	try {
		return {
			session: await req.server.sessions.getSession(req),
			ip: ipOf(req),
			hold: hold && (() => ({ ...hold(req), drop: () => req.raw.destroy() })),
		};
	} catch (error) {
		throw error instanceof TooManyRequests ? tooManyCalls(error) : error;
	}
}

export const tooManyCalls = (refusal: TooManyRequests): TRPCError =>
	new TRPCError({
		code: "TOO_MANY_REQUESTS",
		message: wordsOf(refusal),
		cause: refusal,
	});

export function waitOf(errors: readonly TRPCError[]): Record<string, string> {
	for (const { cause } of errors)
		if (cause instanceof TooManyRequests && cause.wait !== undefined)
			return { "retry-after": String(cause.wait) };
	return {};
}

export function answered(message: string, httpStatus: number): string {
	return environment() === "development" || httpStatus < 500 ? message : "";
}

export const needsSignIn = (request: FastifyRequest): boolean =>
	(request.routeOptions?.config as { signIn?: boolean } | undefined)?.signIn ===
	true;

export class RefusalError extends TRPCError {
	readonly refused: string | undefined;
	constructor({
		code,
		message,
		refused,
	}: {
		readonly code: TRPCError["code"];
		readonly message: string;
		readonly refused?: string | undefined;
	}) {
		super({ code, message });
		this.refused = refused;
	}
}

const SHOWN = 300;

export function errorLine(error: unknown): string {
	const parts: string[] = [];
	let at = error;
	for (let depth = 0; depth < 5 && at !== undefined && at !== null; depth++) {
		const part = at instanceof Error ? at.message || at.name : String(at);
		if (part !== parts.at(-1)) parts.push(part);
		if (!(at instanceof Error)) break;
		at = at.cause;
	}
	const first = parts.join(": ").split("\n")[0] ?? "";
	return JSON.stringify(first.slice(0, SHOWN));
}

const t = initTRPC.context<Context>().create({
	errorFormatter: ({ shape, error }) => {
		const { stack: _stack, ...data } = shape.data;
		const message =
			error instanceof RefusalError
				? shape.message
				: answered(shape.message, shape.data.httpStatus);
		const refused = error instanceof RefusalError ? error.refused : undefined;
		return {
			...shape,
			message,
			data: refused === undefined ? data : { ...data, refused },
		};
	},
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const NOT_SIGNED_IN =
	"you are not signed in, or your session has ended; next: sign in, then try again";

export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
	if (ctx.session === null)
		throw new TRPCError({ code: "UNAUTHORIZED", message: NOT_SIGNED_IN });
	return next({ ctx: { session: ctx.session, signIn: true } });
});
// psytogen:builders
