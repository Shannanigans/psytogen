import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
	type AnyFlow,
	Costs,
	entityOf,
	type Fact,
	type NewFact,
	type PostgresStore,
	type Store,
	type Write,
} from "@psytogen/flow";
import {
	isName,
	nameIn,
	POSITION_SEPARATOR,
	RUN_SEPARATOR,
} from "@psytogen/flow/separators";
import { Cause, Effect, Exit } from "effect";
import { nameInMetrics, OTHER, REFUSED_KINDS, wordOf } from "./metrics.js";

export const TRACES_SENT = 1;

export const MOST_UNSENT = 5_000;

const MOST_REMEMBERED = 1_000;

const MOST_UNREAD = 5_000;

const MOST_EVENTS = 50;

type Said = string | number | boolean;

const oneOf =
	(...words: readonly string[]) =>
	(said: Said) =>
		words.includes(String(said)) ? said : OTHER;
const count = (said: Said) =>
	typeof said === "number" && Number.isFinite(said) ? said : undefined;
const yes = (said: Said) => (said === true ? true : undefined);

const UNTOLD = "*";

type Names = {
	readonly waits: Set<string>;
	readonly tools: Set<string>;
};
const named = new Map<string, Names>();
const services = new Set<string>();

const namesOf = (flow: string): Names => {
	const known = named.get(flow);
	if (known !== undefined) return known;
	const made = {
		waits: new Set<string>(),
		tools: new Set(["describe", "run"]),
	};
	named.set(flow, made);
	return made;
};

/** A journal may hold a step written before a name was held to its form. */
const nameWritten = (step: string): string => {
	const name = nameIn(step);
	return isName(name) ? name : UNTOLD;
};

const stepName = (said: Said, flow: unknown): string => {
	const step = String(said);
	const run = step.indexOf(RUN_SEPARATOR);
	if (run < 0) return nameWritten(step);
	const [tool = ""] = step.slice(run + 1).split(POSITION_SEPARATOR);
	return `${nameWritten(step)}${RUN_SEPARATOR}${namesOf(String(flow)).tools.has(tool) ? tool : UNTOLD}`;
};

const waitName = (said: Said, flow: unknown): string => {
	const name = String(said);
	return namesOf(String(flow)).waits.has(name) ? name : nameWritten(name);
};

const serviceName = (said: Said): string =>
	services.has(String(said)) ? String(said) : UNTOLD;

export const ATTRIBUTES = {
	"http.route": (said: Said) => wordOf("route", String(said)),
	"http.response.status_code": count,
	"psytogen.service": serviceName,
	"psytogen.outcome": oneOf("completed", "failed", "closed", "refused"),
	"psytogen.refusal": oneOf(...REFUSED_KINDS),
	"psytogen.flow": (said: Said) => wordOf("flow", String(said)),
	"psytogen.flow.version": count,
	"psytogen.step": stepName,
	"psytogen.step.seq": count,
	"psytogen.tool": yes,
	"psytogen.attempt": count,
	"psytogen.wait": waitName,
	"psytogen.wait.kind": oneOf("timer", "signal", "guard"),
	"psytogen.wait.timed_out": yes,
	"psytogen.model": (said: Said) => wordOf("model", String(said)),
	"psytogen.tokens.input": count,
	"psytogen.tokens.output": count,
	"psytogen.credits": count,
} as const satisfies Record<
	string,
	(said: Said, flow: unknown) => Said | undefined
>;

export const SPANS = {
	request: {
		name: "<route>",
		from: "the request, as it is answered",
		attributes: ["http.route", "http.response.status_code"],
	},
	service: {
		name: "service <name>",
		from: "the call of the service, as it ends",
		attributes: ["psytogen.service", "psytogen.outcome", "psytogen.refusal"],
	},
	flow: {
		name: "flow <name>",
		from: "`flow_started` and the fact that ends the flow",
		attributes: ["psytogen.flow", "psytogen.flow.version", "psytogen.outcome"],
	},
	step: {
		name: "step <name>",
		from: "the step's first `step_started` and its `step_completed` or `step_failed`",
		attributes: [
			"psytogen.flow",
			"psytogen.step",
			"psytogen.step.seq",
			"psytogen.outcome",
			"psytogen.tool",
			"psytogen.model",
			"psytogen.tokens.input",
			"psytogen.tokens.output",
			"psytogen.credits",
		],
	},
	wait: {
		name: "wait <name>",
		from: "`wait_started` and `wait_ended`",
		attributes: [
			"psytogen.flow",
			"psytogen.wait",
			"psytogen.wait.kind",
			"psytogen.wait.timed_out",
		],
	},
} as const satisfies Record<
	string,
	{
		readonly name: string;
		readonly from: string;
		readonly attributes: readonly (keyof typeof ATTRIBUTES)[];
	}
>;

export const EVENT_ATTRIBUTES = [
	"psytogen.attempt",
	"psytogen.model",
	"psytogen.tokens.input",
	"psytogen.tokens.output",
	"psytogen.credits",
] as const satisfies readonly (keyof typeof ATTRIBUTES)[];

type Attributes = Partial<Record<keyof typeof ATTRIBUTES, unknown>>;

export const attributesOf = (
	given: Attributes,
	allowed: readonly (keyof typeof ATTRIBUTES)[],
) =>
	Object.entries(given).flatMap(([key, value]) => {
		if (
			!allowed.some((each) => each === key) ||
			(typeof value !== "string" &&
				typeof value !== "number" &&
				typeof value !== "boolean")
		)
			return [];
		const said = ATTRIBUTES[key as keyof typeof ATTRIBUTES](
			value,
			given["psytogen.flow"],
		);
		if (said === undefined) return [];
		return [
			{
				key,
				value:
					typeof said === "string"
						? { stringValue: said }
						: typeof said === "boolean"
							? { boolValue: said }
							: Number.isInteger(said)
								? { intValue: String(said) }
								: { doubleValue: said },
			},
		];
	});

export const EVENTS = [
	"model called",
	"attempt failed",
	"begun again",
	"answer misfit",
	"answer lost",
	"run failed",
	"held",
	"resumed",
	"guard refused",
] as const;

type SpanEvent = {
	readonly name: (typeof EVENTS)[number];
	readonly at: number;
	readonly attributes: Attributes;
};

export interface Joined {
	readonly trace: string;
	readonly span: string | undefined;
	readonly sent: boolean;
}

export type Ended = {
	readonly id: string;
	readonly under: Joined;
	readonly what: keyof typeof SPANS;
	readonly name: string;
	readonly from: number;
	readonly to: number;
	readonly failed: boolean;
	readonly attributes: Attributes;
	readonly events?: readonly SpanEvent[] | undefined;
};

const nano = (at: number): string =>
	String(BigInt(Math.round(at)) * 1_000_000n);

const nameOf = ({ what, name, attributes }: Ended): string => {
	switch (what) {
		case "request":
			return wordOf("route", name);
		case "service":
			return `service ${serviceName(name)}`;
		case "flow":
			return `flow ${wordOf("flow", name)}`;
		case "step":
			return `step ${stepName(name, attributes["psytogen.flow"])}`;
		case "wait":
			return `wait ${waitName(name, attributes["psytogen.flow"])}`;
	}
};

export const drawn = (span: Ended) => ({
	traceId: span.under.trace,
	spanId: span.id,
	...(span.under.span === undefined ? {} : { parentSpanId: span.under.span }),
	name: nameOf(span),
	kind: span.what === "request" ? 2 : 1,
	startTimeUnixNano: nano(span.from),
	endTimeUnixNano: nano(Math.max(span.from, span.to)),
	attributes: attributesOf(span.attributes, SPANS[span.what].attributes),
	events: (span.events ?? []).map(({ name, at, attributes }) => ({
		timeUnixNano: nano(at),
		name,
		attributes: attributesOf(attributes, EVENT_ATTRIBUTES),
	})),
	...(span.failed ? { status: { code: 2 } } : {}),
});

let live: { readonly ratio: number } | undefined;
let unsent: Ended[] = [];
let dropped = 0;

export const tracesOn = (): boolean => live !== undefined;

export const traceFromNow = (ratio: number): void => {
	live = { ratio };
};

export const traceNoMore = (): void => {
	live = undefined;
	unsent = [];
	dropped = 0;
	unread = [];
	instances.clear();
	named.clear();
};

export const unsentSpans = (): number => unsent.length;

export const takeSpans = (): readonly Ended[] => unsent.splice(0);

export const holdAgain = (spans: readonly Ended[]): void => {
	const held = [...spans, ...unsent];
	unsent = held.slice(-MOST_UNSENT);
	dropped += held.length - unsent.length;
};

export const dropSpans = (count: number): void => {
	dropped += count;
};

export const droppedSpans = (): number => {
	const count = dropped;
	dropped = 0;
	return count;
};

const send = (span: Ended): void => {
	if (live === undefined || !span.under.sent) return;
	if (unsent.length >= MOST_UNSENT) {
		unsent.shift();
		dropped += 1;
	}
	unsent.push(span);
};

const hashed = (text: string, digits: number): string =>
	createHash("sha256").update(text, "utf8").digest("hex").slice(0, digits);

const flowSpan = (key: string): string => hashed(`${key}\nflow`, 16);
const stepSpan = (key: string, step: string): string =>
	hashed(`${key}\nstep\n${step}`, 16);

type Placed = Joined & { readonly key: string };

const placeWritten = ({ trace, span, sent, key }: Placed) => ({
	id: trace,
	...(span === undefined ? {} : { under: span }),
	sent,
	key,
});

const isHex = (said: unknown, digits: number): said is string =>
	typeof said === "string" &&
	said.length === digits &&
	/^[0-9a-f]+$/.test(said);

const placeRead = (written: unknown): Placed | undefined => {
	if (typeof written !== "object" || written === null) return undefined;
	const { id, under, sent, key } = written as Record<string, unknown>;
	return isHex(id, 32) && isHex(key, 32)
		? {
				trace: id,
				span: isHex(under, 16) ? under : undefined,
				sent: sent === true,
				key,
			}
		: undefined;
};

const random = (digits: number): string =>
	randomBytes(digits / 2).toString("hex");

const chosen = (): boolean => Math.random() < (live?.ratio ?? 0);

type Running = Joined & { readonly span: string };

const running = new AsyncLocalStorage<Running>();
const requests = new WeakMap<object, Running>();

/** Never the caller's `traceparent`: bytes they chose, which the journal would keep. */
const requestOf = (request: object): Running => {
	const known = requests.get(request);
	if (known !== undefined) return known;
	const made = { trace: random(32), span: random(16), sent: chosen() };
	requests.set(request, made);
	return made;
};

const HEALTH = "/health";

type Asked = {
	readonly routeOptions: { readonly url?: string | undefined };
};

/** Hooked after the body is read, which would lose the span. */
export const joinRequest =
	() =>
	(request: Asked, _reply: unknown, done: () => void): void =>
		live === undefined || request.routeOptions.url === HEALTH
			? done()
			: running.run(requestOf(request), done);

export const traceRequest = (
	request: Asked,
	route: string,
	{
		statusCode,
		elapsedTime,
	}: { readonly statusCode: number; readonly elapsedTime: number },
): void => {
	if (live === undefined || request.routeOptions.url === HEALTH) return;
	const own = requestOf(request);
	const to = Date.now();
	send({
		id: own.span,
		under: { ...own, span: undefined },
		what: "request",
		name: route,
		from: to - elapsedTime,
		to,
		failed: statusCode >= 500,
		attributes: {
			"http.route": route,
			"http.response.status_code": statusCode,
		},
	});
};

const spentOf = (cost: unknown): Attributes => {
	if (typeof cost !== "object" || cost === null) return {};
	const { model, input, output, credits } = cost as Record<string, unknown>;
	return {
		"psytogen.model": String(model),
		"psytogen.tokens.input": input,
		"psytogen.tokens.output": output,
		"psytogen.credits": credits,
	};
};

const refusalOf = (error: unknown): { readonly kind?: unknown } | undefined =>
	typeof error === "object" && error !== null && "next" in error
		? (error as { readonly kind?: unknown })
		: undefined;

const joining = (
	writes: readonly Write[],
	under: Joined | undefined,
): readonly Write[] =>
	writes.map((write) => {
		const [first] = write.facts;
		if (first?.type !== "flow_started" || first.trace !== undefined)
			return write;
		const place = {
			...(under ?? { trace: random(32), span: undefined, sent: chosen() }),
			key: random(32),
		};
		const started: NewFact = { ...first, trace: placeWritten(place) };
		return { ...write, facts: [started, ...write.facts.slice(1)] };
	});

export const callTraced = <
	S extends { readonly name: string; readonly run: (input: never) => unknown },
	T extends Store,
	A,
	E,
	R,
>(
	service: S,
	store: T,
	run: (service: S, store: T) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> => {
	const over = live === undefined ? undefined : running.getStore();
	const append = over === undefined ? undefined : store.append;
	if (over === undefined || append === undefined) return run(service, store);
	services.add(service.name);
	const own: Running = { ...over, span: random(16) };
	const from = Date.now();
	const events: SpanEvent[] = [];
	const spending = {
		...service,
		run: (input: never) =>
			Effect.flatMap(Effect.service(Costs), (costs) =>
				Effect.provideService(
					service.run(input) as Effect.Effect<unknown, unknown, Costs>,
					Costs,
					{
						spend: (cost) => {
							costs.spend(cost);
							if (events.length < MOST_EVENTS)
								events.push({
									name: "model called",
									at: Date.now(),
									attributes: spentOf(cost),
								});
						},
					},
				),
			),
	};
	const through: T = {
		...store,
		append: (writes, options) => append(joining(writes, own), options),
	};
	return run(spending, through).pipe(
		Effect.onExit((exit) =>
			Effect.sync(() => {
				const refusal = Exit.isFailure(exit)
					? refusalOf(exit.cause.reasons.find(Cause.isFailReason)?.error)
					: undefined;
				const failed = Exit.isFailure(exit) && refusal === undefined;
				send({
					id: own.span,
					under: over,
					what: "service",
					name: service.name,
					from,
					to: Date.now(),
					failed,
					attributes: {
						"psytogen.service": service.name,
						"psytogen.outcome":
							refusal !== undefined
								? "refused"
								: failed
									? "failed"
									: "completed",
						...(refusal === undefined
							? {}
							: { "psytogen.refusal": refusal.kind ?? "forbidden" }),
					},
					events,
				});
			}),
		),
	);
};

type Open = {
	readonly at: number;
	readonly seq: number;
	readonly kind?: unknown;
	readonly events: SpanEvent[];
};

type Instance = {
	readonly id: string;
	readonly flow: string;
	readonly version: unknown;
	readonly from: number;
	readonly under: Placed;
	seq: number;
	readonly open: Map<string, Open>;
	readonly tools: Set<string>;
	readonly events: SpanEvent[];
};

const instances = new Map<string, Instance>();
type Landed = { readonly flow: string; readonly facts: readonly Fact[] };
let unread: Landed[] = [];
let reading = false;

const PROCESS = randomBytes(32);

/** Keyed, since a plain hash of an instance's id would tell whoever guesses the id. */
const placeOf = ({ entityId, payload }: Fact): Placed => {
	const written = placeRead(payload.trace);
	if (written !== undefined) return written;
	const own = createHmac("sha256", PROCESS).update(entityId).digest("hex");
	const trace = own.slice(0, 32);
	return {
		trace,
		span: undefined,
		sent:
			Number.parseInt(trace.slice(-8), 16) / 0x1_0000_0000 < (live?.ratio ?? 0),
		key: own.slice(32),
	};
};

const FLOW_EVENTS: Readonly<Record<string, SpanEvent["name"]>> = {
	run_failed: "run failed",
	flow_held: "held",
	flow_resumed: "resumed",
	guard_refused: "guard refused",
};
const STEP_EVENTS: Readonly<Record<string, SpanEvent["name"]>> = {
	step_attempted: "attempt failed",
	answer_misfit: "answer misfit",
	answer_lost: "answer lost",
};
const FLOW_ENDS: Readonly<Record<string, string>> = {
	flow_completed: "completed",
	flow_failed: "failed",
	flow_closed: "closed",
};

const toolRuns = (step: string, result: unknown): readonly string[] => {
	const { type, name, calls } = (result ?? {}) as Record<string, unknown>;
	if (type === "tool_chosen") return [`${step}/${String(name)}`];
	return type === "tools_chosen" && Array.isArray(calls)
		? calls.map((call, at) => `${step}/${String(call?.name)}#${at + 1}`)
		: [];
};

const follow = (
	of: Instance,
	{ kind, payload, recordedAt, seq }: Fact,
	sent: (span: Ended) => void,
): void => {
	of.seq = seq;
	const at = recordedAt.getTime();
	const { key } = of.under;
	const under = { ...of.under, span: flowSpan(key) };
	const event = (
		events: SpanEvent[],
		name: SpanEvent["name"],
		attributes: Attributes = {},
	) => {
		if (events.length < MOST_EVENTS) events.push({ name, at, attributes });
	};
	const flowEvent = FLOW_EVENTS[kind];
	if (flowEvent !== undefined) {
		event(of.events, flowEvent);
		return;
	}
	const step = String(payload.step);
	const open = of.open.get(`step ${step}`);
	const stepEvent = STEP_EVENTS[kind];
	if (stepEvent !== undefined && open !== undefined) {
		event(open.events, stepEvent, {
			"psytogen.attempt": payload.attempt,
			...spentOf(payload.cost),
		});
		return;
	}
	if (kind === "step_started") {
		if (open !== undefined) event(open.events, "begun again");
		else of.open.set(`step ${step}`, { at, seq, events: [] });
	} else if (kind === "step_completed" || kind === "step_failed") {
		of.open.delete(`step ${step}`);
		const failed = kind === "step_failed";
		sent({
			id: stepSpan(key, step),
			under,
			what: "step",
			name: step,
			from: open?.at ?? at,
			to: at,
			failed,
			attributes: {
				"psytogen.flow": of.flow,
				"psytogen.step": step,
				"psytogen.step.seq": open?.seq ?? seq,
				"psytogen.outcome":
					payload.refused !== undefined
						? "refused"
						: failed
							? "failed"
							: "completed",
				...(of.tools.delete(step) ? { "psytogen.tool": true } : {}),
				...spentOf(payload.cost),
			},
			events: open?.events,
		});
		for (const run of toolRuns(step, payload.result)) of.tools.add(run);
	} else if (kind === "wait_started") {
		of.open.set(`wait ${String(payload.name)}`, {
			at,
			seq,
			kind: payload.kind,
			events: [],
		});
	} else if (kind === "wait_ended") {
		const name = String(payload.name);
		const wait = of.open.get(`wait ${name}`);
		of.open.delete(`wait ${name}`);
		sent({
			id: hashed(`${key}\nwait\n${name}\n${wait?.seq ?? seq}`, 16),
			under,
			what: "wait",
			name,
			from: wait?.at ?? at,
			to: at,
			failed: false,
			attributes: {
				"psytogen.flow": of.flow,
				"psytogen.wait": name,
				"psytogen.wait.kind": wait?.kind ?? "timer",
				"psytogen.wait.timed_out": payload.timedOut,
			},
		});
	}
	const outcome = FLOW_ENDS[kind];
	if (outcome === undefined) return;
	instances.delete(of.id);
	sent({
		id: flowSpan(key),
		under: of.under,
		what: "flow",
		name: of.flow,
		from: of.from,
		to: at,
		failed: outcome === "failed",
		attributes: {
			"psytogen.flow": of.flow,
			"psytogen.flow.version": Number(of.version),
			"psytogen.outcome": outcome,
		},
		events: of.events,
	});
};

const begunBy = (flow: string, started: Fact): Instance => ({
	id: started.entityId,
	flow,
	version: started.payload.version,
	from: started.recordedAt.getTime(),
	under: placeOf(started),
	seq: started.seq,
	open: new Map(),
	tools: new Set(),
	events: [],
});

const remember = (of: Instance): void => {
	const [earliest] = instances.keys();
	if (instances.size >= MOST_REMEMBERED && earliest !== undefined)
		instances.delete(earliest);
	instances.set(of.id, of);
};

const instanceAt = (
	store: PostgresStore,
	flow: string,
	id: string,
	seq: number,
) =>
	Effect.gen(function* () {
		const known = instances.get(id);
		if (known?.seq === seq - 1) return known;
		instances.delete(id);
		const [started, ...rest] = yield* store.load(id, { upTo: seq - 1 });
		if (started?.kind !== "flow_started") return undefined;
		const read = begunBy(flow, started);
		if (read.under.sent) for (const fact of rest) follow(read, fact, () => {});
		read.seq = seq - 1;
		remember(read);
		return read;
	});

const readLanded = (store: PostgresStore, { flow, facts }: Landed) =>
	Effect.gen(function* () {
		const [first] = facts;
		if (first === undefined) return;
		if (first.kind === "flow_started") remember(begunBy(flow, first));
		const of =
			first.kind === "flow_started"
				? instances.get(first.entityId)
				: yield* instanceAt(store, flow, first.entityId, first.seq);
		if (of === undefined) return;
		for (const fact of facts) {
			if (of.under.sent) follow(of, fact, send);
			else of.seq = fact.seq;
		}
	});

const readUnread = (store: PostgresStore): Effect.Effect<void> =>
	Effect.gen(function* () {
		while (live !== undefined) {
			const next = unread.shift();
			if (next === undefined) return;
			yield* Effect.ignore(readLanded(store, next));
		}
	}).pipe(
		Effect.ensuring(
			Effect.sync(() => {
				reading = false;
			}),
		),
	);

type Named = Pick<AnyFlow, "name" | "waits"> & {
	readonly tools?: readonly { readonly name: string }[];
};

export function traced(
	store: PostgresStore,
	flows: readonly Named[],
): PostgresStore {
	if (!tracesOn()) return store;
	nameInMetrics(
		"flow",
		flows.map(({ name }) => name),
	);
	for (const flow of flows) {
		const { waits, tools } = namesOf(flow.name);
		for (const wait of Object.keys(flow.waits)) waits.add(wait);
		for (const { name } of flow.tools ?? []) tools.add(name);
	}
	const flowOf = (id: string) =>
		flows.find(({ name }) => entityOf(id, name) !== undefined)?.name;
	const stepIn = (writes: readonly Write[]) => {
		for (const { entityId, facts } of writes) {
			const step = facts.find(({ type }) => type === "step_completed")?.step;
			const flow = flowOf(entityId);
			if (step !== undefined && flow !== undefined)
				return { id: entityId, step: String(step) };
		}
		return undefined;
	};
	const joinedAt = (id: string) => {
		const known = instances.get(id);
		return known === undefined
			? Effect.map(store.load(id, { upTo: 1 }), ([started]) =>
					started === undefined ? undefined : placeOf(started),
				)
			: Effect.succeed(known.under);
	};
	return {
		...store,
		append: (writes, options) =>
			Effect.gen(function* () {
				const starts = writes.some(
					({ facts }) => facts[0]?.type === "flow_started",
				);
				const by = starts ? stepIn(writes) : undefined;
				const over =
					by === undefined
						? undefined
						: yield* Effect.orElseSucceed(joinedAt(by.id), () => undefined);
				const facts = yield* store.append(
					starts
						? joining(
								writes,
								by === undefined || over === undefined
									? undefined
									: { ...over, span: stepSpan(over.key, by.step) },
							)
						: writes,
					options,
				);
				const landed = new Map<string, Fact[]>();
				for (const fact of facts) {
					const own = landed.get(fact.entityId) ?? [];
					own.push(fact);
					landed.set(fact.entityId, own);
				}
				for (const [id, own] of landed) {
					const flow = flowOf(id);
					if (flow !== undefined && unread.length < MOST_UNREAD)
						unread.push({ flow, facts: own });
				}
				if (!reading && unread.length > 0) {
					reading = true;
					yield* Effect.forkDetach(readUnread(store));
				}
				return facts;
			}),
	};
}
