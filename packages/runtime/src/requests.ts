import { type Address, ipOf } from "@psytogen/flow";
import type { Duration } from "effect";
import {
	CLOSED,
	type Counted,
	NONE_TAKEN,
	networkOf,
	PAST_ADDRESS,
	PROXIED,
	readOnce,
	TooManyRequests,
	take,
	tally,
} from "./caps.js";
import { tellLog } from "./refusal.js";

export const MOST_COUNTED = 100_000;

export interface RequestCaps {
	readonly address: number | undefined;
	readonly account: number | undefined;
	readonly window: Duration.Input | undefined;
	readonly follows: number | undefined;
	readonly followTime: Duration.Input | undefined;
	readonly callers?: number | undefined;
	readonly now?: (() => number) | undefined;
}

let own: RequestCaps | undefined;

export function useRequestCaps(caps: RequestCaps | undefined): void {
	own = caps;
}

type Sent = {
	readonly ip?: string | undefined;
	readonly headers: object;
};

type Someone = { readonly user: { readonly id: string } } | null;

export interface FollowHeld {
	readonly time: Duration.Input | undefined;
	readonly release: () => void;
}

export interface CountedSessions<Q extends object, S extends Someone> {
	readonly getSession: (request: Q) => Promise<S>;
	readonly count: (request: Q & Sent, calls: number) => Promise<void>;
	readonly hold: (request: Q & Sent) => FollowHeld;
}

const APP = "backend/src/wiring/server/app.ts";

const credentialed = ({ headers }: Sent): boolean =>
	"cookie" in headers || "authorization" in headers;

export function countedSessions<Q extends object, S extends Someone>(
	sessions: { readonly getSession: (request: Q) => Promise<S> },
	project: RequestCaps,
): CountedSessions<Q, S> {
	const addresses = tally();
	const accounts = tally();
	const following = new Map<string, number>();
	const held = new WeakMap<
		object,
		{ calls: number; user?: string; at?: Counted | undefined; taken: number }
	>();
	const charge = (
		who: "address" | "account",
		key: string,
		calls: number,
		kind: "requests" | "lookups" = "requests",
	): Counted | undefined => {
		const caps = own ?? project;
		const most = caps[who];
		if (most === undefined) return undefined;
		return take(
			{
				tally: who === "address" ? addresses : accounts,
				most,
				window: caps.window,
				callers: caps.callers ?? MOST_COUNTED,
				now: caps.now === undefined ? Date.now() : caps.now(),
			},
			kind,
			key,
			calls,
			who === "address"
				? {
						past: PAST_ADDRESS,
						log: `an address with nobody signed in is past its ${most} requests in a window; next: raise the cap if visitors need more: as generated, ADDRESS_REQUESTS in ${APP} ${PROXIED}`,
					}
				: {
						past: "too many requests came from your account",
						log: `an account is past its ${most} requests in a window; next: raise the cap if people need more: as generated, ACCOUNT_REQUESTS in ${APP}`,
					},
		);
	};
	const addressKey = (ip: Address): string => {
		if (typeof ip === "string") return networkOf(ip);
		throw new TooManyRequests(CLOSED);
	};
	const fromAddress = (
		ip: Address,
		calls: number,
		kind?: "requests" | "lookups",
	) => charge("address", addressKey(ip), calls, kind);
	const getSession = readOnce(async (request: Q) => {
		const session = await sessions.getSession(request);
		if (session === null) return session;
		const one = held.get(request) ?? { calls: 1, taken: 0 };
		held.set(request, one);
		one.user = session.user.id;
		charge("account", one.user, one.calls);
		if (one.at !== undefined)
			one.at.requests = Math.max(0, one.at.requests - one.taken);
		return session;
	});
	return {
		getSession,
		count: async (request, calls) => {
			const one = held.get(request) ?? { calls: 0, taken: 0 };
			held.set(request, one);
			if (one.user !== undefined) {
				charge("account", one.user, calls);
				return;
			}
			one.calls += calls;
			try {
				one.at = fromAddress(ipOf(request), calls);
				one.taken += calls;
			} catch (refusal) {
				if (!credentialed(request)) throw refusal;
				let lookup: Counted | undefined;
				try {
					lookup = fromAddress(ipOf(request), 1, "lookups");
				} catch {
					throw refusal;
				}
				if ((await getSession(request)) === null) throw refusal;
				if (lookup !== undefined) lookup.lookups -= 1;
			}
		},
		hold: (request) => {
			const { follows: most, followTime: time } = own ?? project;
			const user = held.get(request)?.user;
			const key =
				user === undefined
					? `address ${addressKey(ipOf(request))}`
					: `account ${user}`;
			const open = following.get(key) ?? 0;
			if (most !== undefined && open >= most) {
				throw new TooManyRequests(
					most <= 0
						? NONE_TAKEN
						: `${user === undefined ? "your network, without signing in, has" : "your account has"} ${open} live pages and downloads open, and no more are taken at once; next: close a page, or let a download end`,
					undefined,
					`${user === undefined ? "an address with nobody signed in" : "an account"} holds its ${most} follows and downloads open; next: raise the cap if people need more: as generated, MOST_FOLLOWS in ${APP}`,
				);
			}
			following.set(key, open + 1);
			let released = false;
			return {
				time,
				release: () => {
					if (released) return;
					released = true;
					const left = (following.get(key) ?? 0) - 1;
					if (left > 0) following.set(key, left);
					else following.delete(key);
				},
			};
		},
	};
}

/** Never the URL as sent, which may spell the same path otherwise. */
type Routed = {
	readonly method?: string | undefined;
	readonly routeOptions: { readonly url?: string | undefined };
};

export const isTyped = ({ routeOptions }: Routed): boolean =>
	routeOptions.url === "/trpc/:path";

const isHealth = ({ method, routeOptions }: Routed): boolean =>
	routeOptions.url === "/health" && (method === "GET" || method === "HEAD");

const callsIn = (request: Routed & { readonly params?: unknown }): number =>
	isTyped(request)
		? String((request.params as { path?: unknown }).path).split(",").length
		: 1;

export const countArrival =
	<Q extends object>(sessions: CountedSessions<Q, Someone>) =>
	async (
		request: Q & Sent & Routed & { readonly params?: unknown },
	): Promise<void> => {
		if (!isHealth(request)) await sessions.count(request, callsIn(request));
	};

export const countBatch =
	<Q extends object>(sessions: CountedSessions<Q, Someone>) =>
	async (request: Q & Sent & { readonly body?: unknown }): Promise<void> => {
		if (Array.isArray(request.body) && request.body.length > 1)
			await sessions.count(request, request.body.length - 1);
	};

export const fromOtherSite = (
	{ headers }: { readonly headers: object },
	allows: (origin: string | undefined) => boolean,
): boolean => {
	const { origin, "sec-fetch-site": site } = headers as Readonly<
		Record<string, unknown>
	>;
	return (
		(site === "cross-site" || site === "same-site") &&
		!allows(typeof origin === "string" ? origin : undefined)
	);
};

export const refuseOtherSites =
	(allows: (origin: string | undefined) => boolean) =>
	async (request: Routed & { readonly headers: object }): Promise<void> => {
		if (!isTyped(request) || !fromOtherSite(request, allows)) return;
		tellLog(
			"a page of another site sent a typed call; next: nothing, or, where that site is the project's own, trust its origin where corsAllows in backend/src/wiring/server/security.ts reads it",
		);
		throw Object.assign(
			new Error(
				"a page of another site sent this, and only this site's own pages are answered; next: open it from this site's own page",
			),
			{ statusCode: 403 },
		);
	};
