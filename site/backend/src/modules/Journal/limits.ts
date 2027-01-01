// Every cap on what flows may start, spend and take, yours to change here. Where a cap may be turned
// off, write `NONE`: its comment says what that costs. `pnpm psytogen project-limits --help` has
// the table.

import { Schema } from "effect";

export const NONE = undefined;

/** A step with no `timeout` of its own. `NONE`: a step that never returns holds a worker's slot until a restart; give the one step that needs longer its own `timeout`. */
export const STEP_TIMEOUT = "10 minutes";

/** A signal's payload and key, in bytes, kept for good. `NONE`: the server's body limit alone bounds it. */
export const MAX_SIGNAL_BYTES = 64 * 1024;

/** Characters of the page a start says it was started from. `NONE`: the server's body limit alone bounds it. */
export const FROM_PAGE = 200;

/** Characters of an entity id a start says it was started from; an address's 254 fits. */
export const FROM_ENTITY = 256;

/** One window every address shares, for callers not signed in. `NONE`: never forgotten while the server runs. */
export const ADDRESS_WINDOW = "1 hour";

/** Starts an address sends in a window, not signed in. Behind a proxy set `TRUST_PROXY` (`.env.example`), or every visitor shares one allowance. The count is each process's own, in memory. */
export const ADDRESS_STARTS = 10;

/** Signals an address sends in a window, not signed in. `NONE`: without end, each a wait takes kept for good. */
export const ADDRESS_SIGNALS = 600;

/** Addresses counted apart, bounding memory: a new one takes the earliest's place. At 0 all share one count. */
export const ADDRESSES = 100_000;

export const atMost = <
	S extends Schema.Top & { readonly Type: string | ReadonlyArray<unknown> },
>(
	schema: S,
	most: number | typeof NONE,
): S =>
	most === NONE
		? schema
		: (schema.check(
				Schema.makeFilter<string | ReadonlyArray<unknown>>(
					(value) =>
						typeof value === "string"
							? [...value].length <= most || `at most ${most} characters`
							: value.length <= most || `at most ${most} items`,
					{
						toJsonSchema: ({ type }) =>
							type === "array" ? { maxItems: most } : { maxLength: most },
					},
				),
			) as S);

// psytogen:limits

export const FLOWS = {
	// psytogen:limits:flows
} as const;
