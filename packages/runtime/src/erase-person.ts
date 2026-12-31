import {
	agentAt,
	endFlow,
	endPersonStreams,
	eraseStream,
	type InstanceRead,
	inboxOf,
	JournalStore,
	MESSAGE_WAIT,
	type PartyId,
	type PeopleUnread,
	personStreams,
	type Refusal,
	requestFlow,
	runUnitOfWork,
	StaleWrite,
	type Store,
	StoreError,
	userOf,
	Writes,
} from "@psytogen/flow";
import { Effect } from "effect";
import { holdsShared } from "./memory.js";

export interface Unerased {
	readonly id: string;
	readonly why: string;
}

export interface PersonStreamsErased {
	readonly ended: number;
	readonly withdrawn: number;
	readonly facts: number;
	readonly undelivered: number;
	readonly left: ReadonlyArray<Unerased>;
	readonly whenOver: ReadonlyArray<Unerased>;
	readonly kept: ReadonlyArray<Unerased>;
}

export interface OnlyKind {
	readonly kind: string;
	readonly still: Effect.Effect<boolean, never, JournalStore>;
	readonly starters: (flow: string, wait: string) => boolean;
}

const PASSES = 5;

const WRITTEN =
	"their streams were still being written to as they were read; next: erase them again";

export const wholeStore = Effect.map(JournalStore, (store) => store as Store);

export const landNow = <A>(
	effect: Effect.Effect<A, never, JournalStore | Writes>,
): Effect.Effect<A, Refusal, JournalStore | Writes> =>
	Effect.gen(function* () {
		yield* Writes;
		return yield* runUnitOfWork(effect, yield* wholeStore);
	}).pipe(
		Effect.catchIf(
			(error): error is StaleWrite | StoreError =>
				error instanceof StaleWrite || error instanceof StoreError,
			Effect.die,
		),
	);

const OPEN =
	"its flow is not over, and does not wait for them; next: erase it again once it is";

const INBOX = "/inbox";

const threadOf = (id: string): string => {
	const flow = requestFlow(id) ?? id;
	const inbox = flow.endsWith(INBOX) ? flow : inboxOf(flow);
	return inbox.slice(0, -INBOX.length);
};

const eraseKind = (
	store: Store,
	person: string,
	{ by, reason }: { readonly by: PartyId; readonly reason: string },
	{ kind, still, starters }: OnlyKind,
) =>
	Effect.gen(function* () {
		const took = { ended: 0, withdrawn: 0, facts: 0, undelivered: 0 };
		const left = new Map<string, string>();
		const answer = () => ({
			...took,
			left: listed(left),
			whenOver: [],
			kept: [],
		});
		const waitsForThem = ({ by: starter, flow, life }: InstanceRead) => {
			if (life.state !== "waiting" || life.wait.payload.kind !== "signal") {
				return false;
			}
			const { name, or } = life.wait.payload;
			return (
				userOf(starter) === (userOf(person) ?? person) &&
				[name, ...(Array.isArray(or) ? or : [])].some(
					(each) => each === MESSAGE_WAIT || starters(flow, String(each)),
				)
			);
		};
		const goesOn = (row: InstanceRead) =>
			row.life.state === "ended"
				? Effect.succeed(undefined)
				: !waitsForThem(row)
					? Effect.succeed(OPEN)
					: endFlow(store, row.id, { by, reason }).pipe(
							Effect.map(() => {
								took.ended += 1;
								return undefined;
							}),
							Effect.catchTags({
								NotEnded: (error) => Effect.succeed(error.reason),
								StaleWrite: () => Effect.succeed(OPEN),
							}),
						);
		for (let after: string | undefined; ; ) {
			const page = yield* personStreams(store, { person, after });
			for (const { id, holds } of page.streams) {
				const first = threadOf(id);
				if (!holds || agentAt(first) !== undefined) continue;
				const current = yield* store.current(first);
				const [row] = current === undefined ? [] : yield* store.rows([current]);
				if ((row?.flow ?? first.split(":", 1)[0]) !== kind) continue;
				if (yield* holdsShared(store, first)) continue;
				if (!(yield* still)) return answer();
				const why = row && (yield* goesOn(row));
				if (why !== undefined) {
					left.set(id, why);
					continue;
				}
				const done = yield* Effect.result(
					eraseStream(store, id, { person, by }),
				);
				if (done._tag === "Failure") {
					if (done.failure._tag === "StoreError") return yield* done.failure;
					left.set(id, done.failure.reason);
					continue;
				}
				took.facts += done.success.emptied;
				took.undelivered += done.success.undelivered?.facts ?? 0;
				if (done.success.left !== undefined) {
					left.set(id, done.success.left.why);
				}
			}
			if (page.next === undefined) return answer();
			after = page.next;
		}
	});

/** All is ended before any text is taken, since an end tells flows an erasure may have passed. */
export const erasePersonStreams = (
	person: string,
	{
		by,
		reason,
		only,
	}: {
		readonly by: PartyId;
		readonly reason: string;
		readonly only?: OnlyKind | undefined;
	},
): Effect.Effect<PersonStreamsErased, PeopleUnread, JournalStore | Writes> =>
	Effect.gen(function* () {
		yield* Writes;
		const store = yield* wholeStore;
		if (only !== undefined) {
			return yield* eraseKind(store, person, { by, reason }, only);
		}
		const took = { ended: 0, withdrawn: 0, facts: 0, undelivered: 0 };
		const total = () => took.ended + took.withdrawn + took.facts;
		for (let pass = 1; ; pass += 1) {
			const before = total();
			const left = new Map<string, string>();
			const whenOver = new Map<string, string>();
			const kept = new Map<string, string>();
			for (let after: string | undefined; ; ) {
				const page = yield* endPersonStreams(store, {
					person,
					by,
					reason,
					after,
				});
				took.ended += page.ended.length;
				took.withdrawn += page.withdrawn.length;
				for (const { id, why } of page.left) left.set(id, why);
				for (const { id, why } of page.kept) kept.set(id, why);
				if (page.next === undefined) break;
				after = page.next;
			}
			const running = new Set(
				[...left.keys()].flatMap((id) => [id, inboxOf(id)]),
			);
			const theirs = (id: string) =>
				Effect.gen(function* () {
					const flow = requestFlow(id) ?? id;
					if (running.has(flow) || running.has(inboxOf(flow))) return true;
					if (agentAt(flow) !== undefined) return true;
					const [row] = yield* store.rows([flow]);
					return userOf(row?.by) === (userOf(person) ?? person);
				});
			for (let after: string | undefined; ; ) {
				const page = yield* personStreams(store, { person, after });
				for (const { id, holds } of page.streams) {
					if (!holds) continue;
					const done = yield* Effect.result(
						eraseStream(store, id, { person, by }),
					);
					if (done._tag === "Failure") {
						if (done.failure._tag === "StoreError") return yield* done.failure;
						left.set(id, done.failure.reason);
						continue;
					}
					const { emptied, undelivered, left: still } = done.success;
					took.facts += emptied;
					took.undelivered += undelivered?.facts ?? 0;
					if (still === undefined || left.has(id)) continue;
					((yield* theirs(id)) ? left : whenOver).set(id, still.why);
				}
				if (page.next === undefined) break;
				after = page.next;
			}
			const settled = total() === before;
			if (!settled && pass < PASSES) continue;
			if (!settled) left.set("streams", WRITTEN);
			return {
				...took,
				left: listed(left),
				whenOver: listed(whenOver),
				kept: listed(kept),
			};
		}
	}).pipe(Effect.catchTag("StoreError", Effect.die));

const listed = (of: ReadonlyMap<string, string>): ReadonlyArray<Unerased> =>
	[...of].map(([id, why]) => ({ id, why }));
