import {
	actsOn,
	addressedTo,
	agentAt,
	CHILD_COUNT_MOST,
	type ChildCount,
	type CompletedSteps,
	childCount,
	childPage,
	comingUp,
	completedSteps,
	correctionsOf,
	costed,
	costOfSteps,
	currentSegment,
	DUE_COUNT_MOST,
	dueCounts,
	ENDED_COUNT_MOST,
	type Erasure,
	endedCount,
	endedPage,
	erasedHistory,
	erasureOf,
	erasuresOf,
	FAMILY_MOST,
	type Fact,
	FLOW_COUNT_MOST,
	FLOW_ENDS,
	FLOWS_A_PAGE,
	type FlowCountsPage,
	type FlowEnd,
	familyFacts,
	flowCounts,
	HELD_COUNT_MOST,
	type History,
	HOLD_REASONS,
	type HoldReason,
	heldCounts,
	historyText,
	holdReasonOf,
	type Instance,
	type InstanceRead,
	inboxOf,
	inboxOfParty,
	instanceErasure,
	isSignal,
	laid,
	latestFacts,
	latestOfKind,
	MESSAGE_WAIT,
	noJournal,
	OPEN_STATES,
	type OpenState,
	type Outbox,
	outboxOf,
	type PostgresStore,
	partyKindOf,
	type Recipient,
	recipientIn,
	recipientOf,
	recordHistoryWithin,
	runService,
	type Span,
	type StoreError,
	SWEEP_INTERVAL,
	segmentsOf,
	statePage,
	stepAt,
	stepEntities,
	takenOf,
	traceOf,
} from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import {
	AGENTS_A_PAGE,
	type Answered,
	type DatabaseRead,
	DUE_SPANS,
	dueBounds,
	failedAs,
	LABELLED_SPANS,
	readAs,
	readOf,
} from "@psytogen/observatory/model";
import { Cause, Duration, Effect, Exit, Fiber, Stream } from "effect";
import { hasJournal, journalUrl, projectDatabase } from "./journal-location.js";
import { openJournal, unreadableLine } from "./journal-read.js";
import { AS_NOBODY } from "./served.js";
import { deployed } from "./services/deployed.js";
import { redact } from "./text.js";
import type { RowSeen } from "./view-acts.js";
import type { Read, ReadAnswer } from "./view-server.js";
import { locationOf } from "./worktrees.js";

export const PAGE_MOST = 50;

export const DUE_LIMIT = Math.floor(DUE_COUNT_MOST / DUE_SPANS);

export const dueCountsShown = <Row>(
	at: number,
	spans: ReadonlyArray<{ readonly count: number; readonly more: boolean }>,
	firsts: ReadonlyArray<Row>,
) => {
	const none = { count: 0, more: false };
	return {
		at: new Date(at).toISOString(),
		overdue: spans[0] ?? none,
		bins: spans.slice(1, -1),
		later: spans.at(-1) ?? none,
		firsts,
	};
};

export const dueFirsts = (
	store: PostgresStore,
	at: number,
): Effect.Effect<ReadonlyArray<InstanceRead>, StoreError> =>
	Effect.map(
		Effect.forEach(LABELLED_SPANS, ([from, to]) =>
			Effect.map(
				comingUp(store, {
					before: { id: "", due: new Date(at + from) },
					limit: 1,
				}),
				(rows) =>
					rows.filter(
						(row) => row.due !== undefined && row.due.getTime() < at + to,
					),
			),
		),
		(each) => each.flat(),
	);

export const SEGMENTS_MOST = 10;

export const WROTE_MOST = 10;

export const NO_JOURNAL = "the code states no journal";

export const NONE_FOUND =
	"no database found: --database <url>, DATABASE_URL in the shell, or DATABASE_URL in the project root's .env";

const BEFORE = "before takes the next the page before answered, whole";

const READ_ONLY = "-c default_transaction_read_only=on";

type Given = ReadonlyMap<string, string>;

type Door<Q> = {
	readonly takes: readonly string[];
	readonly asked: (given: Given) => Q | string;
};

const NOTHING: Door<object> = { takes: [], asked: () => ({}) };

const DOORS = {
	flowCounts: { takes: ["after"], asked: afterIn },
	statePage: {
		takes: ["state", "reason", "flow", "before", "limit"],
		asked: statePageAsked,
	},
	comingUp: { takes: ["before", "limit"], asked: comingUpAsked },
	latestFacts: { takes: ["before", "limit"], asked: latestFactsAsked },
	endedPage: {
		takes: ["state", "flow", "before", "limit"],
		asked: endedPageAsked,
	},
	endedCount: { takes: ["flow"], asked: flowIn },
	heldCounts: { takes: ["flow"], asked: flowIn },
	dueCounts: NOTHING,
	instance: { takes: ["id", "before", "limit"], asked: instanceAsked },
	children: { takes: ["id", "before"], asked: childrenAsked },
	familyFacts: {
		takes: ["id", "before", "limit"],
		asked: (given) => factsOfAsked("familyFacts", given),
	},
	actsOn: {
		takes: ["id", "before", "limit"],
		asked: (given) => factsOfAsked("actsOn", given),
	},
	history: { takes: ["id"], asked: historyAsked },
	inbox: { takes: ["party", "before", "limit"], asked: inboxAsked },
	flowsAt: { takes: ["parties"], asked: flowsAtAsked },
	deploy: NOTHING,
	database: NOTHING,
} satisfies Record<string, Door<object>>;

export type RunningRead = keyof typeof DOORS;

type AskedOf<R extends RunningRead> = ReturnType<(typeof DOORS)[R]["asked"]>;

export function givenIn(
	read: string,
	query: URLSearchParams,
	takes: readonly string[],
): Given | string {
	const given = new Map<string, string>();
	for (const [key, value] of query) {
		if (!takes.includes(key))
			return takes.length === 0
				? `${read} takes no query`
				: `${read} takes ${takes.join(", ")}`;
		if (given.has(key)) return `${read} takes ${key} once`;
		given.set(key, value);
	}
	return given;
}

export function door<R extends RunningRead>(
	read: R,
	query: URLSearchParams,
): AskedOf<R> {
	const { takes, asked }: Door<object> = DOORS[read];
	const given = givenIn(read, query, takes);
	return (typeof given === "string" ? given : asked(given)) as AskedOf<R>;
}

export const limitOf = (text: string | undefined): number | string => {
	if (text === undefined) return PAGE_MOST;
	const limit = /^[1-9]\d{0,2}$/.test(text) ? Number(text) : 0;
	return limit >= 1 && limit <= PAGE_MOST
		? limit
		: `limit takes a whole number from 1 to ${PAGE_MOST}`;
};

const isOpen = (text: unknown): text is OpenState =>
	OPEN_STATES.some((state) => state === text);

const isEnded = (text: unknown): text is FlowEnd =>
	FLOW_ENDS.some((end) => end === text);

const NOT_ENDED = `state takes one of ${FLOW_ENDS.join(", ")}`;

const isText = (value: unknown): value is string =>
	typeof value === "string" && value !== "";

const dateOf = (value: unknown): Date | undefined => {
	if (typeof value !== "string") return undefined;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) || date.toISOString() !== value
		? undefined
		: date;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const holding = (
	value: unknown,
	keys: readonly string[],
	optional: readonly string[] = [],
): Record<string, unknown> | undefined =>
	isRecord(value) &&
	keys.every((key) => Object.hasOwn(value, key)) &&
	Object.keys(value).every(
		(key) => keys.includes(key) || optional.includes(key),
	)
		? value
		: undefined;

const cursorIn = (
	text: string,
	keys: readonly string[],
): Record<string, unknown> | undefined => {
	try {
		return holding(JSON.parse(text), keys);
	} catch {
		return undefined;
	}
};

const isCount = (value: unknown, least: number): value is number =>
	typeof value === "number" && Number.isSafeInteger(value) && value >= least;

type StateAsked = {
	state?: OpenState;
	reason?: HoldReason;
	flow?: string;
	before?: Pick<Instance, "id" | "state" | "due">;
	limit: number;
};

type ComingAsked = { before?: Pick<Instance, "id" | "due">; limit: number };

type FactsAsked = { before?: Pick<Fact, "entityId" | "seq">; limit: number };

type Life = InstanceRead["life"];

type Ended = Extract<Life, { state: "ended" }>;

type EndedAsked = {
	state?: FlowEnd;
	flow?: string;
	before?: { id: string; life: Ended };
	limit: number;
};

const COURSE = ["failed", "wait", "step", "attempt", "attempted"] as const;

const keptIn = (value: unknown): Ended["end"] | undefined => {
	const fact = holding(value, ["seq", "kind", "payload", "recordedAt"]);
	const recordedAt = dateOf(fact?.recordedAt);
	return fact !== undefined &&
		isCount(fact.seq, 1) &&
		isText(fact.kind) &&
		isRecord(fact.payload) &&
		recordedAt !== undefined
		? { seq: fact.seq, kind: fact.kind, payload: fact.payload, recordedAt }
		: undefined;
};

const endedIn = (value: unknown): Ended | undefined => {
	const life = holding(value, ["state", "how", "end", "failures"], COURSE);
	const end = keptIn(life?.end);
	const how = FLOW_ENDS.find((ending) => ending === life?.how);
	if (
		life?.state !== "ended" ||
		end === undefined ||
		how === undefined ||
		!isCount(life.failures, 0)
	)
		return undefined;
	const course: Partial<Record<(typeof COURSE)[number], Ended["end"]>> = {};
	for (const key of COURSE) {
		if (life[key] === undefined) continue;
		const fact = keptIn(life[key]);
		if (fact === undefined) return undefined;
		course[key] = fact;
	}
	return {
		state: "ended",
		how,
		end,
		failures: life.failures,
		failed: course.failed,
		wait: course.wait,
		step: course.step,
		attempt: course.attempt,
		attempted: course.attempted,
	};
};

function flowIn(given: Given): { flow?: string } | string {
	const flow = given.get("flow");
	if (flow === undefined) return {};
	return flow === "" ? "flow takes a flow's name" : { flow };
}

function afterIn(given: Given): { after?: string } | string {
	const after = given.get("after");
	if (after === undefined) return {};
	return after === ""
		? "after takes the last flow of the page before"
		: { after };
}

export const flowCountsShown = ({ every, flows }: FlowCountsPage) => ({
	every: { open: every.open },
	flows,
	next: flows.length < FLOWS_A_PAGE ? null : (flows.at(-1)?.flow ?? null),
});

function statePageAsked(given: Given): StateAsked | string {
	const limit = limitOf(given.get("limit"));
	if (typeof limit === "string") return limit;
	const named = flowIn(given);
	if (typeof named === "string") return named;
	const asked: StateAsked = { limit, ...named };
	const state = given.get("state");
	if (state !== undefined) {
		if (!isOpen(state)) {
			return `state takes one of ${OPEN_STATES.join(", ")}`;
		}
		asked.state = state;
	}
	const reason = given.get("reason");
	if (reason !== undefined) {
		const held = HOLD_REASONS.find((word) => word === reason);
		if (held === undefined)
			return `reason takes one of ${HOLD_REASONS.join(", ")}`;
		if (asked.state !== undefined && asked.state !== "held")
			return "reason narrows the held rows alone: state takes held with it";
		asked.reason = held;
	}
	const text = given.get("before");
	if (text !== undefined) {
		const at = cursorIn(text, ["id", "state", "due"]);
		const due = at?.due === null ? undefined : dateOf(at?.due);
		if (
			at === undefined ||
			!isText(at.id) ||
			!isOpen(at.state) ||
			(at.due !== null && due === undefined)
		)
			return BEFORE;
		asked.before = { id: at.id, state: at.state, due };
	}
	return asked;
}

function comingUpAsked(given: Given): ComingAsked | string {
	const limit = limitOf(given.get("limit"));
	if (typeof limit === "string") return limit;
	const text = given.get("before");
	if (text === undefined) return { limit };
	const at = cursorIn(text, ["id", "due"]);
	const due = dateOf(at?.due);
	if (at === undefined || !isText(at.id) || due === undefined) return BEFORE;
	return { limit, before: { id: at.id, due } };
}

function latestFactsAsked(given: Given): FactsAsked | string {
	const limit = limitOf(given.get("limit"));
	if (typeof limit === "string") return limit;
	const text = given.get("before");
	if (text === undefined) return { limit };
	const at = cursorIn(text, ["entityId", "seq"]);
	if (
		at === undefined ||
		!isText(at.entityId) ||
		typeof at.seq !== "number" ||
		!Number.isSafeInteger(at.seq) ||
		at.seq < 1
	)
		return BEFORE;
	return { limit, before: { entityId: at.entityId, seq: at.seq } };
}

type FactsOfAsked = FactsAsked & { id: string };

function factsOfAsked(read: string, given: Given): FactsOfAsked | string {
	const id = given.get("id");
	if (id === undefined || id === "") return `${read} takes an instance's id`;
	const page = latestFactsAsked(given);
	return typeof page === "string" ? page : { ...page, id };
}

type EveryInboxAsked = FactsAsked & { every: true };

function endedPageAsked(given: Given): EndedAsked | string {
	const limit = limitOf(given.get("limit"));
	if (typeof limit === "string") return limit;
	const named = flowIn(given);
	if (typeof named === "string") return named;
	const asked: EndedAsked = { limit, ...named };
	const state = given.get("state");
	if (state !== undefined) {
		if (!isEnded(state)) return NOT_ENDED;
		asked.state = state;
	}
	const text = given.get("before");
	if (text === undefined) return asked;
	const at = cursorIn(text, ["id", "life"]);
	const life = endedIn(at?.life);
	if (at === undefined || !isText(at.id) || life === undefined) return BEFORE;
	asked.before = { id: at.id, life };
	return asked;
}

type InstanceAsked = { id: string; before?: number; limit: number };

const seqBefore = (text: string | undefined): number | undefined | string => {
	if (text === undefined) return undefined;
	const before = /^[1-9]\d{0,15}$/.test(text) ? Number(text) : 0;
	return Number.isSafeInteger(before) && before >= 2
		? before
		: "before takes the seq the page before answered as next, at least 2";
};

function instanceAsked(given: Given): InstanceAsked | string {
	const id = given.get("id");
	if (id === undefined || id === "") return "instance takes an instance's id";
	const limit = limitOf(given.get("limit"));
	if (typeof limit === "string") return limit;
	const before = seqBefore(given.get("before"));
	if (typeof before === "string") return before;
	return before === undefined ? { id, limit } : { id, before, limit };
}

type ChildrenAsked = { id: string; before?: Pick<Instance, "id"> };

function childrenAsked(given: Given): ChildrenAsked | string {
	const id = given.get("id");
	if (id === undefined || id === "") return "children takes an instance's id";
	const text = given.get("before");
	if (text === undefined) return { id };
	const at = cursorIn(text, ["id"]);
	return at === undefined || !isText(at.id)
		? BEFORE
		: { id, before: { id: at.id } };
}

function historyAsked(given: Given): { id: string } | string {
	const id = given.get("id");
	return id === undefined || id === ""
		? "history takes an instance's id"
		: { id };
}

export type Words = {
	readonly party: string;
	readonly messages: number;
	readonly answers: number;
};

export const wordsIn = (facts: ReadonlyArray<Fact>): Words[] => {
	const by = new Map<string, Words>();
	for (const fact of facts) {
		const { kind, payload } = fact;
		if (kind !== "wait_ended" || typeof payload.signal !== "number") continue;
		const from = payload.from;
		if (typeof from !== "string" || partyKindOf(from) !== "user") continue;
		const took = takenOf(fact);
		const was = by.get(from) ?? { party: from, messages: 0, answers: 0 };
		by.set(
			from,
			took === MESSAGE_WAIT
				? { ...was, messages: was.messages + 1 }
				: { ...was, answers: was.answers + 1 },
		);
	}
	return [...by.values()];
};

export type HistoryShown = {
	readonly id: string;
	readonly head: number;
	readonly facts: number;
	readonly entities: number;
	readonly bytes: number;
	readonly words: readonly Words[];
};

export const HISTORY_MOST = 10_000;

export type CaseHistory =
	| { readonly history: History; readonly shown: HistoryShown }
	| { readonly refused: string }
	| null;

export const historyShown = (history: History): HistoryShown | null => {
	const own = history.facts.filter((fact) => fact.entityId === history.id);
	if (!own.some((fact) => fact.kind === "flow_started")) return null;
	return {
		id: history.id,
		head: Math.max(...own.map((fact) => fact.seq)),
		facts: own.length,
		entities: new Set(
			history.facts
				.filter((fact) => fact.entityId !== history.id)
				.map((fact) => fact.entityId),
		).size,
		bytes: Buffer.byteLength(historyText(history)),
		words: wordsIn(history.facts),
	};
};

export const CURSOR_MOST = 2676;

export const PARTIES_MOST = AGENTS_A_PAGE;

const PARTIES = `parties takes a JSON array of 1 to ${PARTIES_MOST} party ids`;

function flowsAtAsked(given: Given): { parties: string[] } | string {
	let parties: unknown;
	try {
		parties = JSON.parse(given.get("parties") ?? "");
	} catch {
		return PARTIES;
	}
	return Array.isArray(parties) &&
		parties.length >= 1 &&
		parties.length <= PARTIES_MOST &&
		new Set(parties).size === parties.length &&
		parties.every(
			(party) =>
				partyKindOf(party) !== undefined &&
				(party as string).length <= CURSOR_MOST,
		)
		? { parties: parties as string[] }
		: PARTIES;
}

export const flowsAt = (
	store: PostgresStore,
	{ parties }: { parties: readonly string[] },
	actsOf?: ActsOf,
): Effect.Effect<
	ReadonlyArray<{ party: string; row: Shown | null }>,
	StoreError
> =>
	Effect.gen(function* () {
		const current = yield* Effect.forEach(parties, (party) =>
			store.current(party),
		);
		const ids = current.filter((id): id is string => id !== undefined);
		const rows = new Map(
			(ids.length === 0 ? [] : yield* store.rows(ids)).map((row) => [
				row.id,
				shownOf(row, actsOf),
			]),
		);
		return parties.map((party, at) => {
			const id = current[at];
			return {
				party,
				row: (id === undefined ? undefined : rows.get(id)) ?? null,
			};
		});
	});

type InboxAsked = { party: Recipient; before?: number; limit: number };

function inboxAsked(given: Given): InboxAsked | EveryInboxAsked | string {
	const text = given.get("party");
	if (text === undefined) {
		const every = latestFactsAsked(given);
		return typeof every === "string" ? every : { ...every, every: true };
	}
	if (text === "")
		return "party takes a party's id, or is left out for every party's";
	const party = recipientOf(text);
	if (typeof party !== "string") {
		return `party takes a party with an inbox: ${party.problem}`;
	}
	const limit = limitOf(given.get("limit"));
	if (typeof limit === "string") return limit;
	const before = seqBefore(given.get("before"));
	if (typeof before === "string") return before;
	return before === undefined ? { party, limit } : { party, before, limit };
}

export function readOnly(url: string): string {
	const parsed = URL.parse(url);
	if (parsed === null) return url;
	const options = parsed.searchParams.get("options");
	parsed.searchParams.set(
		"options",
		options === null || options.trim() === ""
			? READ_ONLY
			: `${options} ${READ_ONLY}`,
	);
	return parsed.href;
}

const plain = (_key: string, value: unknown): unknown =>
	value instanceof Map ? Object.fromEntries(value) : value;

const json = (value: unknown): ReadAnswer => ({
	kind: "json",
	text: JSON.stringify(value, plain),
});

const refused = (line: string): ReadAnswer => ({ kind: "refused", text: line });

export type ActsOf = (row: InstanceRead) => readonly string[];

export const shownOf = (
	row: InstanceRead,
	actsOf: ActsOf = () => [],
): InstanceRead & {
	readonly stepAt: string | undefined;
	readonly holdReason: HoldReason | undefined;
	readonly acts: readonly string[];
} => ({
	...row,
	stepAt: stepAt(row.life),
	holdReason:
		row.life.state === "held" ? holdReasonOf(row.life.hold) : undefined,
	acts: actsOf(row),
});

const shown =
	<Q>(
		read: (
			store: PostgresStore,
			query: Q,
		) => Effect.Effect<ReadonlyArray<InstanceRead>, StoreError>,
		actsOf: ActsOf | undefined,
	) =>
	(store: PostgresStore, query: Q) =>
		Effect.map(read(store, query), (rows) =>
			rows.map((row) => shownOf(row, actsOf)),
		);

type Shown = ReturnType<typeof shownOf>;

export type Said<F extends Fact = Fact> = Omit<F, "erased"> & {
	readonly erased?: Erasure;
};

const saidBy =
	(records: ReadonlyArray<Fact>) =>
	<F extends Fact>({ erased, ...fact }: F): Said<F> => {
		const erasure =
			erased === undefined
				? undefined
				: erasureOf(
						{ erased },
						records.filter(({ entityId }) => entityId === fact.entityId),
					);
		return erasure === undefined ? fact : { ...fact, erased: erasure };
	};

const saying = <F extends Fact>(
	store: PostgresStore,
	facts: ReadonlyArray<F>,
): Effect.Effect<ReadonlyArray<Said<F>>, StoreError> =>
	Effect.map(
		erasuresOf(store, [
			...new Set(
				facts
					.filter(({ erased }) => erased !== undefined)
					.map(({ entityId }) => entityId),
			),
		]),
		(records) => facts.map(saidBy(records)),
	);

export type LatestShown = Fact & { readonly state: Shown["state"] | null };

export const stateBehind = (
	fact: Pick<Fact, "entityId" | "seq">,
	row: Pick<Shown, "id" | "state" | "head"> | undefined,
): Shown["state"] | null =>
	row !== undefined && row.id === fact.entityId && row.head === fact.seq
		? row.state
		: null;

const latestShown = (
	store: PostgresStore,
	query: FactsAsked,
): Effect.Effect<ReadonlyArray<Said<LatestShown>>, StoreError> =>
	Effect.gen(function* () {
		const facts = yield* latestFacts(store, query);
		const ids = [...new Set(facts.map((fact) => fact.entityId))];
		const rows = ids.length === 0 ? [] : yield* store.rows(ids);
		const byId = new Map(rows.map((row) => [row.id, shownOf(row)]));
		return yield* saying(
			store,
			facts.map((fact) => ({
				...fact,
				state: stateBehind(fact, byId.get(fact.entityId)),
			})),
		);
	});

export type DeliveryShown = {
	readonly instance: string | null;
	readonly next:
		| (NonNullable<Outbox["next"]> & { readonly message: Said | null })
		| null;
};

export const deliveryShown = (
	store: PostgresStore,
	party: string,
): Effect.Effect<DeliveryShown | null, StoreError> =>
	Effect.gen(function* () {
		const outside = recipientOf(party);
		if (typeof outside !== "string" || partyKindOf(outside) !== "outside")
			return null;
		const { instance, next } = yield* outboxOf(store, outside);
		if (next === undefined)
			return { instance: instance?.id ?? null, next: null };
		const [message] = yield* saying(
			store,
			yield* store.load(inboxOfParty(outside), {
				after: next.seq - 1,
				upTo: next.seq,
			}),
		);
		return {
			instance: instance?.id ?? null,
			next: { seq: next.seq, state: next.state, message: message ?? null },
		};
	});

const MESSAGE = "message_received";

export type MessageShown = Fact & {
	readonly party: Recipient | null;
	readonly signal: boolean;
};

const messageShown = (message: Fact): MessageShown => ({
	...message,
	party: addressedTo(message) ?? null,
	signal: isSignal(message),
});

const everyInbox = (
	store: PostgresStore,
	{ before, limit }: FactsAsked,
): Effect.Effect<ReadonlyArray<Said<MessageShown>>, StoreError> =>
	Effect.flatMap(
		latestOfKind(store, { kind: MESSAGE, before, limit }),
		(messages) => saying(store, messages.map(messageShown)),
	);

export type InboxPage = {
	readonly party: Recipient;
	readonly head: number;
	readonly messages: ReadonlyArray<Said<MessageShown>>;
	readonly next: number | null;
	readonly delivery: DeliveryShown | null;
};

export const inboxPage = (
	store: PostgresStore,
	{ party, before, limit }: InboxAsked,
): Effect.Effect<InboxPage, StoreError> =>
	Effect.gen(function* () {
		const inbox = inboxOfParty(party);
		const head = yield* store.highest(inbox);
		const upTo = before === undefined ? head : Math.min(before - 1, head);
		const after = Math.max(0, upTo - limit);
		const messages = yield* store.load(inbox, { after, upTo });
		return {
			party,
			head,
			messages: yield* saying(store, [...messages].reverse().map(messageShown)),
			next: after > 0 ? after + 1 : null,
			delivery: yield* deliveryShown(store, party),
		};
	});

export type InstancePage = {
	readonly row: Shown;
	readonly erased: Erasure | null;
	readonly agent: string | null;
	readonly facts: ReadonlyArray<Said>;
	readonly spans: ReadonlyArray<Span>;
	readonly next: number | null;
	readonly segments: ReadonlyArray<
		Pick<Shown, "id" | "segment" | "state" | "holdReason">
	>;
	readonly inbox: ReadonlyArray<Said>;
	readonly wrote: ReadonlyArray<{
		readonly party: Recipient;
		readonly delivery: DeliveryShown | null;
	}>;
	readonly delivery: DeliveryShown | null;
};

export const wroteTo = (facts: ReadonlyArray<Fact>): ReadonlyArray<Recipient> =>
	stepEntities(facts)
		.flatMap((entity) => {
			const party = recipientIn(entity);
			return party !== undefined && inboxOfParty(party) === entity
				? [party]
				: [];
		})
		.slice(0, WROTE_MOST);

export const instancePage = (
	store: PostgresStore,
	{ id, before, limit }: InstanceAsked,
	actsOf?: ActsOf,
): Effect.Effect<InstancePage | null, StoreError> =>
	Effect.gen(function* () {
		const [row] = yield* store.rows([id]);
		if (row === undefined) return null;
		const upTo =
			before === undefined ? row.head : Math.min(before - 1, row.head);
		const after = Math.max(0, upTo - limit);
		const facts = yield* store.load(id, { after, upTo });
		const first = after === 0 ? [] : yield* store.load(id, { upTo: 1 });
		const own = inboxOf(id);
		const records = yield* erasuresOf(store, [id, own]);
		const erased =
			records.length === 0 ? undefined : yield* instanceErasure(store, id);
		const beside = records.filter(
			({ entityId, seq }) =>
				entityId === id && !facts.some((fact) => fact.seq === seq),
		);
		const corrections = (yield* correctionsOf(
			store,
			costed([...facts, ...beside]).map(({ fact }) => ({ id, seq: fact.seq })),
		)).filter(({ seq }) => !facts.some((fact) => fact.seq === seq));
		const drawn = traceOf(
			id,
			[...first, ...facts, ...beside, ...corrections].sort(
				(a, b) => a.seq - b.seq,
			),
			row.life.state === "ended" ? row.life.end.seq : undefined,
		);
		const current = yield* currentSegment(store, id);
		const newest = segmentsOf(current).slice(-SEGMENTS_MOST).reverse();
		const rows = new Map(
			(newest.length > 1 ? yield* store.rows(newest) : [row]).map((r) => [
				r.id,
				r,
			]),
		);
		const inbox = yield* store.load(own, {
			after: Math.max(0, row.inbox - limit),
			upTo: row.inbox,
		});
		const wrote: Array<InstancePage["wrote"][number]> = [];
		for (const party of wroteTo(facts)) {
			wrote.push({ party, delivery: yield* deliveryShown(store, party) });
		}
		return {
			row: shownOf(row, actsOf),
			erased: erased ?? null,
			agent: agentAt(row.thread) ?? null,
			facts: facts.map(saidBy(records)),
			spans: drawn?.spans ?? [],
			next: after > 0 ? after + 1 : null,
			segments: newest.flatMap((at) => {
				const one = rows.get(at);
				if (one === undefined) return [];
				const { segment, state, holdReason } = shownOf(one);
				return [{ id: at, segment, state, holdReason }];
			}),
			inbox: [...inbox].reverse().map(saidBy(records)),
			wrote,
			delivery: yield* deliveryShown(store, row.thread),
		};
	});

export const STEPS_MOST = 1_000;

export type CostShown = ReturnType<typeof costOfSteps> & {
	readonly more: boolean;
};

const costShown = (read: CompletedSteps, more = false): CostShown => ({
	...costOfSteps(read.steps),
	more: read.more || more,
});

export type ChildShown = Shown & { readonly cost: CostShown };

export type ChildrenPage = {
	readonly count: ChildCount;
	readonly alone: CostShown;
	readonly withChildren: CostShown;
	readonly done: { readonly steps: readonly string[]; readonly more: boolean };
	readonly rows: ReadonlyArray<ChildShown>;
	readonly next: string | null;
};

const costedChildren = (
	store: PostgresStore,
	parent: string,
	before: Pick<Instance, "id"> | undefined,
	actsOf: ActsOf | undefined,
) =>
	Effect.gen(function* () {
		const rows = yield* childPage(store, { parent, before, limit: PAGE_MOST });
		const read = yield* completedSteps(store, {
			ids: rows.flatMap((row) => segmentsOf(row.id)),
			limit: STEPS_MOST,
		});
		const last = rows.at(-1);
		return {
			read,
			rows: rows.map((row): ChildShown => {
				const thread = new Set(segmentsOf(row.id));
				return {
					...shownOf(row, actsOf),
					cost: costShown({
						steps: read.steps.filter((step) => thread.has(step.id)),
						more: read.more,
					}),
				};
			}),
			next:
				last === undefined || rows.length < PAGE_MOST
					? null
					: JSON.stringify({ id: last.id }),
		};
	});

export const childrenPage = (
	store: PostgresStore,
	{ id, before }: ChildrenAsked,
	actsOf?: ActsOf,
): Effect.Effect<ChildrenPage | null, StoreError> =>
	Effect.gen(function* () {
		const [row] = yield* store.rows([id]);
		if (row === undefined) return null;
		const opening = laid(yield* store.load(id, { upTo: 1 }));
		const count = yield* childCount(store, {
			parent: id,
			limit: CHILD_COUNT_MOST,
		});
		const alone = yield* completedSteps(store, {
			ids: [id],
			limit: STEPS_MOST,
		});
		const first = yield* costedChildren(store, id, undefined, actsOf);
		const page =
			before === undefined
				? first
				: yield* costedChildren(store, id, before, actsOf);
		return {
			count,
			alone: costShown(alone),
			withChildren: costShown(
				{
					steps: [...alone.steps, ...first.read.steps],
					more: alone.more || first.read.more,
				},
				count.more || count.count > first.rows.length,
			),
			done: {
				steps: [
					...new Set(
						[
							...opening.map(({ kind, payload }) => ({
								kind,
								step: String(payload.step),
							})),
							...alone.steps,
						]
							.filter((step) => step.kind === "step_completed")
							.map((step) => step.step),
					),
				],
				more: alone.more,
			},
			rows: page.rows,
			next: page.next,
		};
	});

export type FamilyShown =
	| { readonly rows: ReadonlyArray<Said>; readonly next: string | null }
	| { readonly tooLarge: number };

const factAt = (fact: Pick<Fact, "entityId" | "seq">) => ({
	entityId: fact.entityId,
	seq: fact.seq,
});

const familyShown = (
	store: PostgresStore,
	query: FactsOfAsked,
): Effect.Effect<FamilyShown, StoreError> =>
	familyFacts(store, query).pipe(
		Effect.flatMap((facts) => saying(store, facts)),
		Effect.map((rows): FamilyShown => {
			const last = rows.at(-1);
			return {
				rows,
				next:
					last === undefined || rows.length < query.limit
						? null
						: JSON.stringify(factAt(last)),
			};
		}),
		Effect.catchTag("FamilyTooLarge", () =>
			Effect.succeed({ tooLarge: FAMILY_MOST }),
		),
	);

function held(url: string, woke: (listening: boolean) => void) {
	const opened = Promise.withResolvers<PostgresStore>();
	opened.promise.catch(() => undefined);
	const fiber = Effect.runFork(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* openJournal(readOnly(url), {
					maxConnections: 2,
				});
				opened.resolve(store);
				if (store.wakes !== undefined) {
					const heard = yield* store.wakes;
					yield* Stream.runForEach(heard, (wake) =>
						Effect.sync(() => woke(typeof wake === "string")),
					);
				}
				yield* Effect.never;
			}),
		).pipe(
			Effect.catchCause((cause) =>
				Effect.sync(() => opened.reject(Cause.squash(cause))),
			),
		),
	);
	return {
		store: opened.promise,
		close: () => Effect.runPromise(Fiber.interrupt(fiber)),
	};
}

export type RunningStart = {
	root: string;
	manifest: Manifest;
	database?: string | undefined;
	shell?: string | undefined;
	tell: () => void;
	actsOf?: ActsOf;
};

export type Running = {
	reads: Readonly<Record<RunningRead, Read>>;
	url: string | undefined;
	seen(id: string): Promise<RowSeen | null | string>;
	history(id: string): Promise<CaseHistory>;
	held(flow: string): Promise<number | string>;
	close(): Promise<void>;
};

export async function openRunning(start: RunningStart): Promise<Running> {
	const journal = hasJournal(start.manifest);
	const url = journal
		? await journalUrl({
				flag: start.database,
				shell: start.shell,
				file: () => projectDatabase(start.root),
			})
		: undefined;
	let live = false;
	let closed = false;
	let gathered: ReturnType<typeof setTimeout> | undefined;
	const woke = (listening: boolean) => {
		if (listening) live = true;
		if (closed || gathered !== undefined) return;
		gathered = setTimeout(() => {
			gathered = undefined;
			start.tell();
		}, Duration.toMillis(SWEEP_INTERVAL));
	};
	const store = url === undefined ? undefined : held(url, woke);
	const lineOf = (error: unknown): string => {
		const line = unreadableLine(error, url ?? "");
		return url === undefined ? line : redact(line, readOnly(url));
	};
	const answer = async <A>(
		run: (store: PostgresStore) => Effect.Effect<A, StoreError>,
	): Promise<Answered<A>> => {
		if (!journal) return failedAs(NO_JOURNAL);
		if (store === undefined) return failedAs(NONE_FOUND);
		let opened: PostgresStore;
		try {
			opened = await store.store;
		} catch (error) {
			return failedAs(lineOf(error));
		}
		const exit = await Effect.runPromiseExit(run(opened));
		return Exit.isSuccess(exit)
			? readAs(exit.value)
			: failedAs(lineOf(Cause.squash(exit.cause)));
	};
	const standing = async () => {
		if (!journal) return failedAs(NO_JOURNAL);
		if (url === undefined) return failedAs(NONE_FOUND);
		const read = await Effect.runPromise(
			runService(deployed, { database: readOnly(url) }, AS_NOBODY, noJournal),
		);
		return read.state === "failed" ? failedAs(redact(read.line, url)) : read;
	};
	const caseHistory = async (id: string): Promise<CaseHistory> => {
		const read = await answer((opened) =>
			recordHistoryWithin(opened, id, HISTORY_MOST),
		);
		if (read.state === "failed") return { refused: read.line };
		if (read.read === undefined)
			return {
				refused: `${id} holds more than ${HISTORY_MOST} facts with the entities its steps name; psytogen history writes it whole`,
			};
		const erased = erasedHistory(read.read.facts);
		if (erased !== undefined)
			return { refused: `${id} ${erased}; next: add an instance not erased` };
		const shown = historyShown(read.read);
		return shown === null ? null : { history: read.read, shown };
	};
	const once =
		<Q>(
			asked: (query: URLSearchParams) => Q | string,
			reply: (asked: Q) => Promise<ReadAnswer>,
		): Read =>
		async (rest, query) => {
			if (rest.length > 0) return undefined;
			const at = asked(query);
			return typeof at === "string" ? refused(at) : reply(at);
		};
	const pageOf = async <Q extends { limit: number }, R>(
		query: Q,
		run: (
			store: PostgresStore,
			query: Q,
		) => Effect.Effect<ReadonlyArray<R>, StoreError>,
		cursor: (last: R) => object,
	): Promise<ReadAnswer> => {
		const rows = await answer((opened) => run(opened, query));
		if (rows.state === "failed") return json(rows);
		const last = rows.read.at(-1);
		return json(
			readAs({
				rows: rows.read,
				next:
					last === undefined || rows.read.length < query.limit
						? null
						: JSON.stringify(cursor(last)),
			}),
		);
	};
	const paged = <Q extends { limit: number }, R>(
		asked: (query: URLSearchParams) => Q | string,
		run: (
			store: PostgresStore,
			query: Q,
		) => Effect.Effect<ReadonlyArray<R>, StoreError>,
		cursor: (last: R) => object,
	): Read => once(asked, (query) => pageOf(query, run, cursor));
	const status = async (): Promise<DatabaseRead> => {
		if (!journal) return { database: "no journal" };
		if (url === undefined) return { database: "none found", line: NONE_FOUND };
		const located = locationOf(url);
		const at =
			located.named === "located"
				? { host: located.host, port: located.port, name: located.name }
				: null;
		const probe = await answer((opened) => comingUp(opened, { limit: 1 }));
		if (readOf(probe) !== undefined && at !== null) {
			return { database: "answering", at, live };
		}
		return {
			database: "not answering",
			at,
			line:
				probe.state === "failed"
					? probe.line
					: "the database's URL is not a URL",
		};
	};
	return {
		reads: {
			flowCounts: once(
				(query) => door("flowCounts", query),
				async ({ after }) =>
					json(
						await answer((opened) =>
							Effect.map(
								flowCounts(opened, { after, limit: FLOW_COUNT_MOST }),
								flowCountsShown,
							),
						),
					),
			),
			statePage: paged(
				(query) => door("statePage", query),
				shown(statePage, start.actsOf),
				(row) => ({
					id: row.id,
					state: row.state,
					due: row.due?.toISOString() ?? null,
				}),
			),
			comingUp: paged(
				(query) => door("comingUp", query),
				shown(comingUp, start.actsOf),
				(row) => ({
					id: row.id,
					due: row.due?.toISOString() ?? null,
				}),
			),
			latestFacts: paged(
				(query) => door("latestFacts", query),
				latestShown,
				factAt,
			),
			endedPage: paged(
				(query) => door("endedPage", query),
				shown(endedPage, start.actsOf),
				(row) => ({ id: row.id, life: row.life }),
			),
			endedCount: once(
				(query) => door("endedCount", query),
				async ({ flow }) =>
					json(
						await answer((opened) =>
							Effect.all({
								completed: endedCount(opened, {
									state: "completed",
									flow,
									limit: ENDED_COUNT_MOST,
								}),
								failed: endedCount(opened, {
									state: "failed",
									flow,
									limit: ENDED_COUNT_MOST,
								}),
								ended: endedCount(opened, {
									state: "ended",
									flow,
									limit: ENDED_COUNT_MOST,
								}),
								closed: endedCount(opened, {
									state: "closed",
									flow,
									limit: ENDED_COUNT_MOST,
								}),
							} satisfies Record<FlowEnd, unknown>),
						),
					),
			),
			heldCounts: once(
				(query) => door("heldCounts", query),
				async ({ flow }) =>
					json(
						await answer((opened) =>
							heldCounts(opened, { flow, limit: HELD_COUNT_MOST }),
						),
					),
			),
			dueCounts: once(
				(query) => door("dueCounts", query),
				async () => {
					const at = Date.now();
					return json(
						await answer((opened) =>
							Effect.all([
								dueCounts(opened, {
									bounds: dueBounds(at).map((bound) => new Date(bound)),
									limit: DUE_LIMIT,
								}),
								dueFirsts(opened, at),
							]).pipe(
								Effect.map(([spans, firsts]) =>
									dueCountsShown(
										at,
										spans,
										firsts.map((row) => shownOf(row, start.actsOf)),
									),
								),
							),
						),
					);
				},
			),
			instance: once(
				(query) => door("instance", query),
				async (query) =>
					json(
						await answer((opened) => instancePage(opened, query, start.actsOf)),
					),
			),
			children: once(
				(query) => door("children", query),
				async (query) =>
					json(
						await answer((opened) => childrenPage(opened, query, start.actsOf)),
					),
			),
			familyFacts: once(
				(query) => door("familyFacts", query),
				async (query) =>
					json(await answer((opened) => familyShown(opened, query))),
			),
			actsOn: paged(
				(query) => door("actsOn", query),
				(opened, query) =>
					Effect.flatMap(actsOn(opened, query), (acts) => saying(opened, acts)),
				factAt,
			),
			history: once(
				(query) => door("history", query),
				async ({ id }) => {
					const read = await caseHistory(id);
					return json(
						read === null
							? readAs(null)
							: "refused" in read
								? failedAs(read.refused)
								: readAs(read.shown),
					);
				},
			),
			flowsAt: once(
				(query) => door("flowsAt", query),
				async (query) =>
					json(await answer((opened) => flowsAt(opened, query, start.actsOf))),
			),
			inbox: once(
				(query) => door("inbox", query),
				async (query) =>
					"every" in query
						? pageOf(query, everyInbox, factAt)
						: json(await answer((opened) => inboxPage(opened, query))),
			),
			deploy: once(
				(query) => door("deploy", query),
				async () => json(await standing()),
			),
			database: once(
				(query) => door("database", query),
				async () => json(await status()),
			),
		},
		url,
		seen: async (id) => {
			const read = await answer((opened) => opened.rows([id]));
			if (read.state === "failed") return read.line;
			const [row] = read.read;
			return row === undefined
				? null
				: { state: row.state, head: row.head, flow: row.flow };
		},
		history: caseHistory,
		held: async (flow) => {
			const read = await answer((opened) =>
				heldCounts(opened, { flow, limit: HELD_COUNT_MOST }),
			);
			if (read.state === "failed") return read.line;
			const { reasons, none } = read.read;
			return [...Object.values(reasons), none].reduce(
				(sum, { count }) => sum + count,
				0,
			);
		},
		close: async () => {
			closed = true;
			clearTimeout(gathered);
			await store?.close();
		},
	};
}
