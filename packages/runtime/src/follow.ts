// Every event's fields are written out, never spread from a fact, which may hold what no follower
// is shown: instructions, a tool's input and output, an error, a person's id.

import {
	type AnyFlow,
	answeredBySignal,
	answerRefused,
	type Calling,
	endedAs,
	type Fact,
	FileRef,
	FLOW_ENDS,
	type FlowEvent,
	type FlowFact,
	flowFactOf,
	flowOn,
	flowStateOf,
	follow,
	followers,
	INSTANCE_STATES,
	MESSAGE_WAIT,
	RETRY,
	type StoreError,
	type StoreReads,
	segmentsOf,
} from "@psytogen/flow";
import { Effect, Schema, Stream } from "effect";
import { unsaidOf } from "./agent-type.js";
import { type LastSaid, lastSaidOf } from "./conversation.js";

export const register = followers();

const at = { flow: Schema.String, seq: Schema.Number };

const STEP_STATES = ["running", "completed", "failed", "refused"] as const;

export const FollowEvent = Schema.Union([
	Schema.Struct({ type: Schema.Literal("started"), ...at }),
	Schema.Struct({
		type: Schema.Literal("step"),
		...at,
		step: Schema.String,
		state: Schema.Literals(STEP_STATES),
		erased: Schema.optional(Schema.String),
	}),
	Schema.Struct({
		type: Schema.Literal("message"),
		...at,
		text: Schema.String,
		erased: Schema.optional(Schema.String),
		files: Schema.optional(Schema.Array(FileRef)),
	}),
	Schema.Struct({
		type: Schema.Literal("erased"),
		...at,
		files: Schema.Array(Schema.String),
	}),
	Schema.Struct({
		type: Schema.Literal("said"),
		...at,
		step: Schema.String,
		text: Schema.String,
	}),
	Schema.Struct({
		type: Schema.Literal("progress"),
		flow: Schema.String,
		step: Schema.String,
		text: Schema.String,
	}),
	Schema.Struct({
		type: Schema.Literal("tool"),
		...at,
		name: Schema.String,
		done: Schema.Boolean,
	}),
	Schema.Struct({
		type: Schema.Literal("state"),
		...at,
		state: Schema.Literals(INSTANCE_STATES),
		wait: Schema.optional(
			Schema.Struct({
				name: Schema.String,
				kind: Schema.Literals(["signal", "guard", "timer"]),
				reason: Schema.optional(Schema.String),
				seq: Schema.Number,
			}),
		),
		resume: Schema.optional(Schema.Struct({ name: Schema.String })),
		word: Schema.optional(Schema.String),
		end: Schema.optional(Schema.Literals(FLOW_ENDS)),
	}),
	Schema.Struct({
		type: Schema.Literal("navigation"),
		...at,
		path: Schema.String,
	}),
]);

export type FollowEvent = typeof FollowEvent.Type;

export class Tracked<A> {
	constructor(
		readonly id: string,
		readonly data: A,
	) {}
}

type Place = {
	readonly flow: string;
	readonly seq: number;
	readonly nth: number;
	readonly state: number;
};

// The id travels back in a header, which holds ASCII alone.
const idOf = ({ flow, seq, nth, state }: Place): string =>
	[seq, nth, state, encodeURIComponent(flow)].join(".");

const PLACE = /^(\d{1,15})\.(\d{1,15})\.(\d{1,15})\.(.+)$/;

const placeOf = (id: string): Place | undefined => {
	const [, seq, nth, state, flow] = PLACE.exec(id) ?? [];
	if (flow === undefined || flow.includes("%00")) return undefined;
	try {
		return {
			flow: decodeURIComponent(flow),
			seq: Number(seq),
			nth: Number(nth),
			state: Number(state),
		};
	} catch {
		return undefined;
	}
};

export const segmentAt = (eventId: string): string | undefined =>
	placeOf(eventId)?.flow;

const text = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;

const fields = (value: unknown): Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

const isFileRef = Schema.is(FileRef);

const filesOf = (value: unknown): FileRef[] =>
	Array.isArray(value)
		? value.flatMap((each) =>
				isFileRef(each)
					? [
							{
								sha256: each.sha256,
								mediaType: each.mediaType,
								size: each.size,
							},
						]
					: [],
			)
		: [];

const erasedOf = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((each): each is string => typeof each === "string")
		: [];

const stepStateOf = (
	read: Extract<FlowFact, { readonly step: string }>,
): (typeof STEP_STATES)[number] => {
	switch (read.kind) {
		case "step_started":
			return "running";
		case "step_failed":
			return "failed";
		case "step_completed":
			return read.refused === true ? "refused" : "completed";
	}
};

export function eventsOf(
	flow: string,
	fact: Fact,
	personal: ReadonlyArray<string>,
	unsaid: (step: string) => boolean = () => false,
): FollowEvent[] {
	const { seq } = fact;
	const read = flowFactOf(fact);
	const taken = read?.erased === undefined ? {} : { erased: read.erased };
	switch (read?.kind) {
		case "flow_started":
			return [{ type: "started", flow, seq }];
		case "step_started":
		case "step_failed":
			return [
				{ type: "step", flow, seq, step: read.step, state: stepStateOf(read) },
			];
		case "step_completed": {
			const { step, said, call } = read;
			const erased = erasedOf(fact.payload.erased);
			const gone: FollowEvent[] =
				erased.length === 0
					? []
					: [{ type: "erased", flow, seq, files: erased }];
			const landed = {
				type: "step",
				flow,
				seq,
				step,
				state: stepStateOf(read),
				...taken,
			} as const;
			if (unsaid(step)) return [...gone, landed];
			const words: FollowEvent[] =
				said === undefined
					? []
					: [{ type: "said", flow, seq, step, text: said }];
			if (call !== undefined) {
				return [
					...gone,
					...words,
					{ type: "tool", flow, seq, name: call.name, done: call.ran },
				];
			}
			return [...gone, ...(words.length > 0 ? words : [landed])];
		}
		case "wait_ended": {
			if (!personal.includes(read.name)) return [];
			const whole = read.erased !== undefined && read.payload === null;
			const said = whole ? "" : text(fields(read.payload).text);
			if (said === undefined) return [];
			const files = filesOf(fields(read.payload).files);
			return [
				{
					type: "message",
					flow,
					seq,
					text: said,
					...taken,
					...(files.length === 0 ? {} : { files }),
				},
			];
		}
		default:
			return [];
	}
}

export type FollowState = Extract<FollowEvent, { readonly type: "state" }>;

const starterIn = (facts: ReadonlyArray<Fact>): string | undefined => {
	for (const fact of facts) {
		const read = flowFactOf(fact);
		if (read?.kind === "flow_started") return read.by;
	}
	return undefined;
};

export function followStateOf(
	flow: string,
	facts: ReadonlyArray<Fact>,
	definition: AnyFlow,
	caller: Calling,
): FollowState {
	const last = facts[facts.length - 1];
	const read = flowStateOf(facts);
	const at = { type: "state", flow, seq: last?.seq ?? 0 } as const;
	const end = endedAs(read.state);
	const over = end === undefined ? {} : { end };
	if (read.state === "waiting" || read.state === "failing") {
		return { ...at, ...read };
	}
	if (read.state === "held") {
		const rule = Object.hasOwn(definition.waits, RETRY)
			? definition.waits[RETRY]
			: undefined;
		const resumes =
			rule !== undefined &&
			answerRefused(
				{ flow: definition.name, name: RETRY, answer: rule.answer },
				caller,
				starterIn(facts),
			) === undefined;
		return {
			...at,
			state: read.state,
			...(resumes ? { resume: { name: RETRY } } : {}),
		};
	}
	if (read.state === "completed") {
		const word = text(fields(read.result).ended);
		return {
			...at,
			state: read.state,
			...(word === undefined ? {} : { word }),
			...over,
		};
	}
	return { ...at, state: read.state, ...over };
}

export interface Following {
	readonly holdingIn: (
		store: StoreReads,
		flow: string,
		id: string,
	) => Effect.Effect<{ readonly id: string }, StoreError>;
	readonly definitionOf: (name: string) => AnyFlow;
	readonly navigate: { readonly name: string };
	readonly navigationOf: (fact: Fact) => string | undefined;
}

type Taken = {
	readonly place: Place;
	readonly midway: ReadonlySet<string>;
	readonly head: number;
};

const takenAt = (place: Place, facts: ReadonlyArray<Fact>): Taken => {
	const midway = new Set<string>();
	for (const fact of facts) {
		const read = flowFactOf(fact);
		if (read?.kind === "step_started") midway.add(read.step);
		else if (read?.kind === "step_completed" || read?.kind === "step_failed")
			midway.delete(read.step);
	}
	return { place, midway, head: facts.at(-1)?.seq ?? 0 };
};

type Read = {
	readonly facts: Fact[];
	readonly midway: Set<string>;
	readonly sent: string;
	readonly at: Place;
};

const compared = (state: FollowState): string =>
	JSON.stringify({ ...state, seq: 0 });

const shown = (
	id: string,
	definition: AnyFlow,
	navigationOf: Following["navigationOf"] | undefined,
	caller: Calling,
	taken: Taken | undefined,
) => {
	const personal = personalOf(definition);
	const unsaid = unsaidOf(definition);
	const from = taken?.place ?? { flow: id, seq: 0, nth: 0, state: 0 };
	const start = (): Read => ({
		facts: [],
		midway: new Set(taken?.midway),
		sent: "",
		at: from,
	});
	const next = (
		read: Read,
		batch: ReadonlyArray<FlowEvent>,
	): readonly [Read, Tracked<FollowEvent>[]] => {
		const events: Tracked<FollowEvent>[] = [];
		let { at } = read;
		const send = (event: FollowEvent, now: Partial<Place> = {}) => {
			at = { ...at, ...now };
			events.push(new Tracked(idOf(at), event));
		};
		for (const event of batch) {
			if (event.type === "progress") {
				const { step, text } = event;
				if (!unsaid(step) && !read.midway.has(step))
					send({ type: "progress", flow: id, step, text });
				continue;
			}
			const { fact } = event;
			const { seq } = fact;
			read.facts.push(fact);
			if (read.midway.size > 0 && seq > (taken?.head ?? 0)) {
				const begun = flowFactOf(fact);
				if (begun?.kind === "step_started") read.midway.delete(begun.step);
			}
			if (seq < from.seq) continue;
			const path = navigationOf?.(fact);
			const all: FollowEvent[] = [
				...eventsOf(id, fact, personal, unsaid),
				...(path === undefined
					? []
					: [{ type: "navigation", flow: id, seq, path } as const]),
			];
			const had = seq === from.seq ? from.nth : 0;
			for (const [index, each] of all.entries())
				if (index >= had) send(each, { seq, nth: index + 1 });
		}
		const last = read.facts.at(-1)?.seq ?? 0;
		if (
			last === 0 ||
			last < Math.max(from.seq, from.state) ||
			!batch.some((event) => event.type === "fact")
		) {
			return [{ ...read, at }, events];
		}
		const stateOf = (facts: ReadonlyArray<Fact>) =>
			followStateOf(id, facts, definition, caller);
		const before =
			read.sent === "" && from.state > 0
				? compared(stateOf(read.facts.filter(({ seq }) => seq <= from.state)))
				: read.sent;
		const state = stateOf(read.facts);
		const sent = compared(state);
		if (sent !== before) send(state, { state: last });
		return [{ ...read, sent, at }, events];
	};
	return { start, next };
};

const personalOf = (definition: AnyFlow): ReadonlyArray<string> =>
	Object.entries(definition.waits)
		.filter(
			([name, wait]) => answeredBySignal(wait.answer) || name === MESSAGE_WAIT,
		)
		.map(([name]) => name);

const offers = (definition: AnyFlow, tool: string): boolean =>
	"tools" in definition &&
	Array.isArray(definition.tools) &&
	definition.tools.some(
		(offered: { readonly name?: unknown }) => offered.name === tool,
	);

const shownOf = (
	id: string,
	definition: AnyFlow,
	following: Following,
	caller: Calling,
	taken?: Taken,
) =>
	shown(
		id,
		definition,
		offers(definition, following.navigate.name)
			? following.navigationOf
			: undefined,
		caller,
		taken,
	);

export const lastSaidIn = (
	store: StoreReads,
	id: string,
	definition: AnyFlow,
): Effect.Effect<LastSaid | undefined, StoreError> =>
	Effect.gen(function* () {
		const personal = personalOf(definition);
		const unsaid = unsaidOf(definition);
		const said = (at: string, facts: ReadonlyArray<Fact>) =>
			lastSaidOf(facts.flatMap((fact) => eventsOf(at, fact, personal, unsaid)));
		const facts = yield* store.load(id);
		const last = said(id, facts);
		const before = segmentsOf(id).at(-2);
		if (last !== undefined || before === undefined) return last;
		const earlierFacts = yield* store.load(before);
		return starterIn(earlierFacts) === starterIn(facts)
			? said(before, earlierFacts)
			: undefined;
	});

export interface Segment {
	readonly starter: string | undefined;
	readonly events: (caller: Calling) => Stream.Stream<Tracked<FollowEvent>>;
}

const wayTo = (
	store: StoreReads,
	first: string,
	holder: string,
): Effect.Effect<ReadonlyArray<string>, StoreError> =>
	Effect.gen(function* () {
		let way = segmentsOf(holder);
		while (!way.includes(first)) {
			const parent = (yield* store.instance(way[0] ?? holder))?.parent;
			if (parent === undefined) return [holder];
			way = [...segmentsOf(parent), ...way];
		}
		return way.slice(way.indexOf(first));
	});

const replayed = (
	store: StoreReads,
	id: string,
	{ start, next }: ReturnType<typeof shown>,
) =>
	Stream.unwrap(
		Effect.map(store.load(id), (facts) =>
			Stream.fromIterable(
				next(
					start(),
					facts.map((fact): FlowEvent => ({ type: "fact", fact })),
				)[1],
			),
		),
	);

type Way = {
	readonly sent: ReadonlyArray<string>;
	readonly left: ReadonlyArray<string>;
	readonly place: Place | undefined;
};

export const followSegments = (
	store: StoreReads,
	flow: string,
	id: string,
	following: Following,
	after?: string | undefined,
): Stream.Stream<Segment> => {
	const way = Effect.flatMap(following.holdingIn(store, flow, id), (holder) =>
		wayTo(store, flowOn(flow, id), holder.id),
	);
	const begun = Effect.gen(function* () {
		const left = yield* way;
		const place = after === undefined ? undefined : placeOf(after);
		const at = place === undefined ? -1 : left.indexOf(place.flow);
		const head =
			place === undefined || at < 0
				? undefined
				: (yield* store.instance(place.flow))?.head;
		return place === undefined ||
			head === undefined ||
			Math.max(place.seq, place.state) > head
			? { sent: [], left, place: undefined }
			: { sent: left.slice(0, at), left: left.slice(at), place };
	});
	const step = ({ sent, left, place }: Way) =>
		Effect.gen(function* () {
			const [current, ...rest] =
				left.length > 0
					? left
					: (yield* way).filter((segment) => !sent.includes(segment));
			if (current === undefined) return undefined;
			const row = yield* store.instance(current);
			const taken =
				place === undefined
					? undefined
					: takenAt(place, yield* store.load(current));
			const definition = following.definitionOf(row?.flow ?? flow);
			const segment: Segment = {
				starter: row?.by,
				events: (caller) => {
					const read = shownOf(current, definition, following, caller, taken);
					return Stream.orDie(
						rest.length > 0
							? replayed(store, current, read)
							: follow(store, current, register).pipe(
									Stream.mapAccumArray(read.start, read.next),
								),
					);
				},
			};
			const next: Way = {
				sent: [...sent, current],
				left: rest,
				place: undefined,
			};
			return [segment, next] as const;
		});
	return Stream.unwrap(
		Effect.map(begun, (first) =>
			Stream.unfold<Way, Segment, StoreError, never>(first, step),
		),
	).pipe(Stream.orDie);
};
