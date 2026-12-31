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
export const ADDRESS_STARTS = 60;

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

/**
 * The most bytes of files one model call of an agent type sends, counted by
 * the sizes its messages name: the newest message's files first, then each
 * earlier message's, until the next would pass it; that file and every one
 * before it is never read, and the model is told its kind and size instead.
 * A file within it is sent again with each call while it fits, its tokens
 * paid each time. Where add files ran, the worker refuses to start while
 * its MAX_FILE_BYTES is more than this, so the newest message's first file
 * is always sent. At 0 no file's bytes are sent. `NONE`: every file of the
 * conversation's segment is sent with every call, each call growing with
 * them.
 */
export const MAX_ASK_FILE_BYTES = 10 * 1024 * 1024;

// psytogen:limits

export const FLOWS = {
	"Order.triage": {
		/**
		 * The conversations one user starts in a day; at 0 no user starts one.
		 * `NONE`: a user's starts of a day are not counted, and neither is what
		 * they can spend.
		 */
		MOST_A_DAY: 20,
		/**
		 * The credits a segment's asks may spend, one credit one US dollar; at
		 * 0 every ask is refused, and a conversation ends at its first message.
		 * `NONE`: no ask is refused for its cost, and a segment spends whatever
		 * its `TURNS` messages cost.
		 */
		BUDGET: 0.25,
		/**
		 * The credits a conversation's summaries may spend, over all its
		 * segments, apart from `BUDGET`: a close asks the model for a summary
		 * while they have spent less, so a segment that has spent its budget
		 * still closes with one; once they have spent it, and at 0, none is
		 * asked and the conversation ends. `NONE`: a summary is asked at every
		 * close, whatever the summaries have spent.
		 */
		SUMMARY_BUDGET: 0.1,
		/**
		 * The segments a conversation runs before it ends. `NONE`: a
		 * conversation never ends for its length, so one start spends a budget
		 * a segment for as long as its messages come.
		 */
		SEGMENTS: 4,
		/**
		 * The messages a segment answers before it closes into the next, at
		 * least 1: any other number is refused as the server starts. `NONE`: no
		 * segment closes for its length, so `SEGMENTS` ends nothing; the one
		 * journal grows four facts a message or more, is read whole at every
		 * message, and every message is sent to the model each time.
		 */
		TURNS: 20,
		/**
		 * The messages a close hands the next segment, the last few; at 0 none.
		 * `NONE`: every message is handed on, so each segment's journal and
		 * each ask's input grow with the whole conversation.
		 */
		RECENT: 6,
		/**
		 * How long the conversation waits for its next message before it ends.
		 * `NONE`: a conversation left open stays open until it is sent `end`;
		 * it spends nothing while it waits.
		 */
		MESSAGE_WITHIN: "1 day",
		/**
		 * How long a delegation waits for its delegate's report. `NONE`: a
		 * delegate that never reports leaves the conversation waiting, taking
		 * no message, until an operator ends it.
		 */
		REPLY_WITHIN: "10 minutes",
		/**
		 * The delegates a conversation starts, over all its segments; at 0 it
		 * starts none. `NONE`: a conversation starts a delegate, each with a
		 * budget of its own, for every delegation its starter approves.
		 */
		DELEGATIONS: 4,
		/**
		 * The most tokens one reply of the model may hold, a whole number of at
		 * least 1: a reply of no tokens is no reply, and any other number is
		 * refused as the server starts. `NONE`: a reply is as long as
		 * the provider lets it be, and so is its price.
		 */
		OUTPUT_TOKENS: 2048,
	},
	// psytogen:limits:flows
} as const;
