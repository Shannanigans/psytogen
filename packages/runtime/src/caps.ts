import { isIP } from "node:net";
import {
	type Address,
	type Calling,
	type Calls,
	capStarts,
	isRequest,
	type Store,
	startsAndSignalsIn,
	type Write,
} from "@psytogen/flow";
import { Duration, Effect } from "effect";

export class TooManyRequests extends Error {
	override readonly name = "TooManyRequests";
	readonly statusCode = 429;
	constructor(
		message: string,
		readonly wait?: number | undefined,
		log?: string | undefined,
	) {
		super(message, log === undefined ? {} : { cause: new Error(log) });
	}
}

export function readOnce<R extends object, T>(
	read: (request: R) => Promise<T>,
): (request: R) => Promise<T> {
	const reads = new WeakMap<R, Promise<T>>();
	return (request) => {
		const known = reads.get(request);
		if (known !== undefined) return known;
		const answer = read(request);
		reads.set(request, answer);
		return answer;
	};
}

export interface Caps {
	readonly FLOWS: Readonly<
		Record<string, { readonly MOST_A_DAY?: number | undefined }>
	>;
	readonly ADDRESS_WINDOW: Duration.Input | undefined;
	readonly ADDRESS_STARTS: number | undefined;
	readonly ADDRESS_SIGNALS: number | undefined;
	readonly ADDRESSES: number | undefined;
}

export interface AddressCaps {
	readonly starts: number | undefined;
	readonly signals: number | undefined;
	readonly window: Duration.Input | undefined;
	readonly addresses: number | undefined;
	readonly now?: (() => number) | undefined;
}

export const addressCapsOf = (caps: Caps): AddressCaps => ({
	starts: caps.ADDRESS_STARTS,
	signals: caps.ADDRESS_SIGNALS,
	window: caps.ADDRESS_WINDOW,
	addresses: caps.ADDRESSES,
});

export const UNCOUNTED: AddressCaps = {
	starts: undefined,
	signals: undefined,
	window: undefined,
	addresses: undefined,
};

export const OTHERS = "others";

export type Counted = {
	starts: number;
	signals: number;
	requests: number;
	lookups: number;
};

export type Tally = {
	until: number;
	readonly counts: Map<string, Counted>;
	/** One iterator kept for the map's life: a new one steps over every key deleted before the first it finds. */
	readonly earliest: Iterator<string>;
};

export const tally = (): Tally => {
	const counts = new Map<string, Counted>();
	return { until: 0, counts, earliest: counts.keys() };
};

export const take = (
	{
		tally: held,
		most,
		window,
		callers,
		now,
	}: {
		readonly tally: Tally;
		readonly most: number;
		readonly window: Duration.Input | undefined;
		readonly callers: number | undefined;
		readonly now: number;
	},
	kind: keyof Counted,
	key: string,
	calls: number,
	{ past, log }: { readonly past: string; readonly log: string },
): Counted => {
	const { counts } = held;
	if (now >= held.until) {
		counts.clear();
		held.until =
			window === undefined
				? Number.POSITIVE_INFINITY
				: now + Duration.toMillis(window);
	}
	const under = callers === 0 ? OTHERS : key;
	const count = counts.get(under) ?? {
		starts: 0,
		signals: 0,
		requests: 0,
		lookups: 0,
	};
	if (count[kind] + calls > Math.ceil(most)) {
		const left = Math.ceil((held.until - now) / 1000);
		const wait = Number.isFinite(left) ? left : undefined;
		if (most <= 0) throw new TooManyRequests(NONE_TAKEN, wait, log);
		const next =
			calls > Math.ceil(most)
				? "send fewer calls in one request"
				: wait === undefined
					? "try again later"
					: `try again in ${wait} second${wait === 1 ? "" : "s"}`;
		throw new TooManyRequests(`${past}; next: ${next}`, wait, log);
	}
	count[kind] += calls;
	if (callers && !counts.has(under) && counts.size >= callers)
		counts.delete(held.earliest.next().value);
	counts.set(under, count);
	return count;
};

export const NONE_TAKEN =
	"requests like this are not taken here; next: ask whoever runs this project to let you";

export const PAST_ADDRESS =
	"too many requests came from your network without signing in";

export const CLOSED =
	"the connection closed before the request was taken; next: send it again and keep the connection open for the answer";

const LIMITS = "backend/src/modules/Journal/limits.ts";

export const PROXIED =
	"(behind a proxy every visitor shares its address until TRUST_PROXY names the proxy)";

let own: AddressCaps | undefined;
const written = tally();

export function useAddressCaps(caps: AddressCaps | undefined): void {
	own = caps;
	written.counts.clear();
	written.until = 0;
}

export function addressesCounted(): number {
	return written.counts.size;
}

const groups = (side: string): number[] =>
	side === ""
		? []
		: side.split(":").flatMap((group) => {
				if (!group.includes(".")) return [Number.parseInt(group, 16)];
				const [a = 0, b = 0, c = 0, d = 0] = group.split(".").map(Number);
				return [a * 256 + b, c * 256 + d];
			});

export function networkOf(ip: string): string {
	const [bare = ""] = ip.split("%");
	const family = isIP(bare);
	if (family === 4) return bare;
	if (family !== 6) return OTHERS;
	const [front = "", back] = bare.split("::");
	const head = groups(front);
	const tail = back === undefined ? [] : groups(back);
	const all = [
		...head,
		...new Array<number>(8 - head.length - tail.length).fill(0),
		...tail,
	];
	const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = all;
	if (a + b + c + d + e === 0 && f === 0xffff) {
		return `${g >> 8}.${g & 255}.${h >> 8}.${h & 255}`;
	}
	return `${[a, b, c, d].map((each) => each.toString(16)).join(":")}::/64`;
}

export function admit(
	kind: "starts" | "signals",
	ip: Address,
	project: AddressCaps,
): void {
	const caps = own ?? project;
	const most = caps[kind];
	if (most === undefined) return;
	const name = kind === "starts" ? "ADDRESS_STARTS" : "ADDRESS_SIGNALS";
	if (typeof ip !== "string") {
		throw new TooManyRequests(
			CLOSED,
			undefined,
			`${kind} by callers not signed in are counted by address, and a connection closed before its address was read; next: nothing, or set the cap NONE: as generated, ${name} in ${LIMITS}`,
		);
	}
	take(
		{
			tally: written,
			most,
			window: caps.window,
			callers: caps.addresses,
			now: caps.now === undefined ? Date.now() : caps.now(),
		},
		kind,
		networkOf(ip),
		1,
		{
			past: PAST_ADDRESS,
			log: `an address with nobody signed in is past its ${most} ${kind} in a window; next: raise the cap if callers need more: as generated, ${name} in ${LIMITS} ${PROXIED}`,
		},
	);
}

const tried = new WeakMap<Calling, Set<string>>();

export function countUnwritten(caller: Calling, caps: Caps): void {
	if (!isRequest(caller) || tried.has(caller)) return;
	tried.set(caller, new Set());
	admit("starts", caller.address, addressCapsOf(caps));
}

const tooMany = (flow: string, count: number, most: number) =>
	new TooManyRequests(
		most <= 0
			? NONE_TAKEN
			: `you have started this ${count} time${count === 1 ? "" : "s"} in the last day, the most a person may; next: try again in a day`,
		undefined,
		`a user is past the ${most} starts of ${flow} a day; next: raise its MOST_A_DAY in ${LIMITS} if users need more`,
	);

const sentTooMany = (
	_agent: string,
	flow: string,
	count: number,
	most: number,
) =>
	new TooManyRequests(
		most <= 0
			? NONE_TAKEN
			: `you have sent this agent ${count} message${count === 1 ? "" : "s"} in the last day, the most it takes from a person; next: try again in a day`,
		undefined,
		`a user is past the ${most} messages a day to an agent of ${flow}; next: raise its MOST_A_DAY in ${LIMITS} if users need more`,
	);

export function capped<S extends Store>(store: S, caps: Caps): S {
	const mostOf = (flow: string): number | undefined =>
		Object.hasOwn(caps.FLOWS, flow) ? caps.FLOWS[flow]?.MOST_A_DAY : undefined;
	const project = addressCapsOf(caps);
	const unsigned = (writes: ReadonlyArray<Write>) => {
		const { starts, signals } = startsAndSignalsIn(writes);
		return {
			starts: starts.filter(({ by }) => by === undefined).length,
			signals: signals.filter((by) => by === undefined).length,
		};
	};
	const byAddress = (caller: Calls, writes: ReadonlyArray<Write>) =>
		Effect.gen(function* () {
			const all = unsigned(writes);
			if (all.starts + all.signals === 0) return;
			const calling = Effect.isEffect(caller) ? yield* caller : caller;
			if (!isRequest(calling)) return;
			yield* Effect.sync(() => {
				const seen = tried.get(calling) ?? new Set<string>();
				tried.set(calling, seen);
				const first = unsigned(
					writes.filter((write) => !seen.has(write.entityId)),
				);
				for (const write of writes) seen.add(write.entityId);
				for (let each = 0; each < first.starts; each += 1)
					admit("starts", calling.address, project);
				for (let each = 0; each < first.signals; each += 1)
					admit("signals", calling.address, project);
			});
		});
	const day = capStarts(store, {
		mostOf,
		over: tooMany,
		sentOver: sentTooMany,
	});
	const append: Store["append"] = (writes, options) =>
		Effect.gen(function* () {
			if (options?.caller !== undefined)
				yield* byAddress(options.caller, writes);
			return yield* day.append(writes, options);
		});
	return { ...day, append };
}
