import { createHash } from "node:crypto";
import { Effect } from "effect";
import { type FamilyMember, family } from "./condition.js";
import { type Call, costed, creditsIn } from "./cost.js";
import { passedOver } from "./delivery.js";
import { describeFailure } from "./describe.js";
import { erasureOf, orErased } from "./erased.js";
import { partyIn } from "./id.js";
import { startedVersion } from "./instances.js";
import { endedInError } from "./lifecycle.js";
import { POSITION_SEPARATOR, RUN_SEPARATOR } from "./separators.js";
import { laid, snapshotIn } from "./snapshot.js";
import { endOf } from "./states.js";
import type { Fact, Store, StoreError } from "./store.js";
import { postgresStore, visible } from "./store.js";

export type SpanAttributes = Record<string, string | number | boolean>;

export interface SpanEvent {
	name: string;
	seq: number;
	time: string;
	attributes: SpanAttributes;
}

export interface Span {
	id: string;
	parent?: string;
	seq: number;
	name: string;
	kind: "flow" | "step" | "wait";
	start: string;
	end?: string;
	status?: { error: string };
	attributes: SpanAttributes;
	events: SpanEvent[];
}

export interface Trace {
	traceId: string;
	flow: string;
	id: string;
	last: string;
	spans: Span[];
}

type OtlpValue =
	| { stringValue: string }
	| { boolValue: boolean }
	| { intValue: string }
	| { doubleValue: number };

interface OtlpKeyValue {
	key: string;
	value: OtlpValue;
}

interface OtlpEvent {
	timeUnixNano: string;
	name: string;
	attributes: OtlpKeyValue[];
}

interface OtlpSpan {
	traceId: string;
	spanId: string;
	parentSpanId?: string;
	name: string;
	kind: 1;
	startTimeUnixNano: string;
	endTimeUnixNano: string;
	attributes: OtlpKeyValue[];
	events: OtlpEvent[];
	status?: { code: 2; message: string };
}

export interface OtlpTraces {
	resourceSpans: Array<{
		resource: { attributes: OtlpKeyValue[] };
		scopeSpans: Array<{ scope: { name: string }; spans: OtlpSpan[] }>;
	}>;
}

const hex = (text: string): string =>
	createHash("sha256").update(text, "utf8").digest("hex");

const traceIdOf = (flowId: string): string => hex(flowId).slice(0, 32);

const spanIdOf = (flowId: string, seq: number): string =>
	hex(`${flowId}:${seq}`).slice(0, 16);

const iso = (fact: Fact): string => fact.recordedAt.toISOString();

const STEP_KINDS = new Set([
	"step_started",
	"step_attempted",
	"step_conflicted",
	"step_completed",
	"step_failed",
	"answer_misfit",
	"answer_lost",
]);

const ANSWERS = new Set([
	"model_answered",
	"tool_chosen",
	"tool_refused",
	"tool_called",
	"tool_unavailable",
	"tool_requested",
	"ask_refused",
	"tools_chosen",
]);

const record = (
	value: unknown,
): Readonly<Record<string, unknown>> | undefined =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Readonly<Record<string, unknown>>)
		: undefined;

const costAttributes = (call: Call<Fact> | undefined): SpanAttributes => {
	const attributes: SpanAttributes = {};
	if (call !== undefined) {
		const { cost, fact, corrected } = call;
		attributes["psytogen.model"] = String(cost.model);
		attributes["psytogen.model.reason"] = String(cost.reason);
		attributes["psytogen.model.answered"] = String(cost.answered);
		if (Array.isArray(cost.failed)) {
			attributes["psytogen.model.failed"] = JSON.stringify(cost.failed);
		}
		if (Number.isFinite(cost.input)) {
			attributes["psytogen.tokens.input"] = cost.input as number;
		}
		if (Number.isFinite(cost.output)) {
			attributes["psytogen.tokens.output"] = cost.output as number;
		}
		if (!Number.isFinite(cost.input) || !Number.isFinite(cost.output)) {
			attributes["psytogen.tokens.unknown"] = true;
		}
		if (typeof cost.cached === "number") {
			attributes["psytogen.tokens.cached"] = cost.cached;
		}
		const credits = creditsIn(cost);
		if (credits !== undefined) attributes["psytogen.credits"] = credits;
		const recorded = creditsIn(fact.payload.cost);
		if (corrected !== undefined && recorded !== undefined) {
			attributes["psytogen.credits.recorded"] = recorded;
		}
		if (record(cost.clamped) !== undefined) {
			attributes["psytogen.tokens.clamped"] = JSON.stringify(cost.clamped);
		}
	}
	return attributes;
};

const completedAttributes = (
	closing: Fact,
	call: Call<Fact> | undefined,
): SpanAttributes => {
	const attributes: SpanAttributes = {};
	const result = record(closing.payload.result);
	if (typeof result?.type === "string" && ANSWERS.has(result.type)) {
		attributes["psytogen.answer"] = result.type;
		if (typeof result.reason === "string") {
			attributes["psytogen.answer.reason"] = result.reason;
		}
	}
	Object.assign(attributes, costAttributes(call));
	if (typeof closing.payload.instructions === "string") {
		attributes["psytogen.instructions"] = closing.payload.instructions;
	} else if (closing.payload.instructions === null) {
		attributes["psytogen.instructions.none"] = true;
	}
	const passed = passedOver(closing.payload);
	if (passed !== undefined) attributes["psytogen.erased"] = passed;
	const abandoned = record(closing.payload.abandoned);
	if (abandoned !== undefined) {
		attributes["psytogen.abandoned"] = true;
		attributes["psytogen.conflict.entity"] = String(abandoned.entityId);
		attributes["psytogen.conflict.seq"] = Number(abandoned.seq);
	}
	return attributes;
};

const workerOf = (fact: Fact): SpanAttributes =>
	typeof fact.payload.worker === "string"
		? { "psytogen.worker": fact.payload.worker }
		: {};

const flowEventAttributes = (
	fact: Fact,
	words: (fact: Fact, field: "error" | "reason") => string,
): SpanAttributes | undefined => {
	switch (fact.kind) {
		case "flow_started": {
			const snapshot = snapshotIn([fact]);
			return snapshot === undefined
				? undefined
				: {
						"psytogen.snapshot.from": snapshot.from,
						"psytogen.snapshot.answers": snapshot.passed.length,
					};
		}
		case "guard_refused":
			return {
				"psytogen.guard": String(fact.payload.name),
				"psytogen.guard.reason": words(fact, "reason"),
			};
		case "run_failed":
			return {
				"psytogen.error": words(fact, "error"),
				...workerOf(fact),
			};
		case "flow_held":
			return {
				"psytogen.held.reason": String(fact.payload.reason),
				"psytogen.failures": Number(fact.payload.failures),
				"psytogen.error": words(fact, "error"),
				...workerOf(fact),
			};
		case "flow_resumed":
			return {
				"psytogen.signal": Number(fact.payload.signal),
				...(partyIn(fact.payload.by) === undefined
					? {}
					: { "psytogen.resumed.by": String(fact.payload.by) }),
				...workerOf(fact),
			};
		default:
			return undefined;
	}
};

export const traceOf = (
	flowId: string,
	facts: ReadonlyArray<Fact>,
	end: number | undefined,
): Trace | undefined => {
	const raw = [...facts].sort((a, b) => a.seq - b.seq);
	const shown = visible(raw);
	const started = shown.find((f) => f.kind === "flow_started");
	const lastFact = raw.at(-1);
	if (started === undefined || lastFact === undefined) return undefined;
	const words = (fact: Fact, field: "error" | "reason") =>
		orErased(fact, fact.payload[field], raw);
	const erased = (fact: Fact | undefined): SpanAttributes => {
		const erasure = fact && erasureOf(fact, raw);
		return erasure === undefined ? {} : { "psytogen.erased": erasure.words };
	};
	const flowName = String(started.payload.flow);
	const root = spanIdOf(flowId, started.seq);

	const ended = shown.find((f) => f.seq === end);
	const endAt = (closing: Fact | undefined) => {
		const at = closing ?? ended;
		return at === undefined ? {} : { end: iso(at) };
	};
	const flowEvents: SpanEvent[] = [];
	for (const f of shown) {
		const attributes = flowEventAttributes(f, words);
		if (attributes === undefined) continue;
		flowEvents.push({
			name: f.kind,
			seq: f.seq,
			time: iso(f),
			attributes: { ...attributes, ...erased(f) },
		});
	}
	for (const f of raw) {
		if (f.kind !== "rewound") continue;
		flowEvents.push({
			name: "rewound",
			seq: f.seq,
			time: iso(f),
			attributes: { "psytogen.rewound.to": Number(f.payload.to) },
		});
	}
	flowEvents.sort((a, b) => a.seq - b.seq);
	const how = ended === undefined ? undefined : endOf(ended);
	const flowSpan: Span = {
		id: root,
		seq: started.seq,
		name: `flow ${flowName}`,
		kind: "flow",
		start: iso(started),
		...(ended === undefined ? {} : { end: iso(ended) }),
		...(ended !== undefined && how !== undefined && endedInError(how)
			? { status: { error: words(ended, "error") } }
			: {}),
		attributes: {
			"psytogen.flow": flowName,
			"psytogen.flow.id": flowId,
			"psytogen.flow.version": startedVersion(flowId, started),
			...(typeof ended?.payload.worker === "string"
				? { "psytogen.worker": ended.payload.worker }
				: {}),
			...erased(erasureOf(started, raw) === undefined ? ended : started),
		},
		events: flowEvents,
	};

	const chosen = new Map<string, { ask: string; tool: string }>();
	for (const f of laid(shown)) {
		if (f.kind !== "step_completed") continue;
		const result = record(f.payload.result);
		if (result?.type === "tools_chosen" && Array.isArray(result.calls)) {
			const ask = String(f.payload.step);
			for (const [k, each] of result.calls.entries()) {
				const call = record(each);
				if (typeof call?.name !== "string" || call.refused !== undefined) {
					continue;
				}
				chosen.set(
					`${ask}${RUN_SEPARATOR}${call.name}${POSITION_SEPARATOR}${k + 1}`,
					{ ask, tool: call.name },
				);
			}
			continue;
		}
		if (result?.type !== "tool_chosen" || typeof result.name !== "string") {
			continue;
		}
		const ask = String(f.payload.step);
		chosen.set(`${ask}${RUN_SEPARATOR}${result.name}`, {
			ask,
			tool: result.name,
		});
	}

	const steps = new Map<string, Fact[]>();
	for (const f of shown) {
		if (!STEP_KINDS.has(f.kind)) continue;
		const name = String(f.payload.step);
		const own = steps.get(name) ?? [];
		own.push(f);
		steps.set(name, own);
	}

	const costs = new Map(costed(shown).map((call) => [call.fact.seq, call]));
	const spans: Span[] = [];
	for (const [name, own] of steps) {
		const [first] = own;
		if (first === undefined) continue;
		const last = own.findLast(
			(f) =>
				f.kind === "step_completed" ||
				f.kind === "step_failed" ||
				f.kind === "step_started",
		);
		const closing = last?.kind === "step_started" ? undefined : last;
		const attributes: SpanAttributes = { "psytogen.step": name };
		let opening = first;
		if (first.kind !== "step_started") {
			opening = shown.filter((f) => f.seq < first.seq).at(-1) ?? first;
			attributes["psytogen.start"] = "inferred";
		}
		const startedRuns = own.filter((f) => f.kind === "step_started");
		const worker =
			closing?.payload.worker ?? startedRuns.at(-1)?.payload.worker;
		if (typeof worker === "string") attributes["psytogen.worker"] = worker;
		const tool = chosen.get(name);
		if (tool !== undefined) {
			attributes["psytogen.ask"] = tool.ask;
			attributes["psytogen.tool"] = tool.tool;
		}
		if (closing?.kind === "step_completed") {
			Object.assign(
				attributes,
				completedAttributes(closing, costs.get(closing.seq)),
			);
		}
		Object.assign(attributes, erased(closing));
		const events: SpanEvent[] = [];
		for (const f of own) {
			if (f.kind === "step_attempted") {
				events.push({
					name: "step_attempted",
					seq: f.seq,
					time: iso(f),
					attributes: {
						"psytogen.attempt": Number(f.payload.attempt),
						"psytogen.error": words(f, "error"),
						...erased(f),
					},
				});
			} else if (f.kind === "step_conflicted") {
				events.push({
					name: "step_conflicted",
					seq: f.seq,
					time: iso(f),
					attributes: {
						"psytogen.conflict.entity": String(f.payload.entityId),
						"psytogen.conflict.seq": Number(f.payload.seq),
						...workerOf(f),
					},
				});
			} else if (f.kind === "answer_misfit" || f.kind === "answer_lost") {
				events.push({
					name: f.kind,
					seq: f.seq,
					time: iso(f),
					attributes: costAttributes(costs.get(f.seq)),
				});
			} else if (f.kind === "step_failed") {
				events.push({
					name: "step_failed",
					seq: f.seq,
					time: iso(f),
					attributes: { "psytogen.error": words(f, "error"), ...erased(f) },
				});
			} else if (f.kind === "step_started" && f !== first) {
				events.push({
					name: "step_started",
					seq: f.seq,
					time: iso(f),
					attributes: { "psytogen.worker": String(f.payload.worker) },
				});
			}
		}
		spans.push({
			id: spanIdOf(flowId, first.seq),
			parent: root,
			seq: first.seq,
			name: `step ${name}`,
			kind: "step",
			start: iso(opening),
			...endAt(closing),
			...(closing?.kind === "step_failed"
				? { status: { error: words(closing, "error") } }
				: {}),
			attributes,
			events,
		});
	}

	for (const f of shown) {
		if (f.kind !== "wait_started") continue;
		const name = String(f.payload.name);
		const waitEnded = shown.find(
			(g) =>
				g.seq > f.seq && g.kind === "wait_ended" && g.payload.name === name,
		);
		const kind = typeof f.payload.kind === "string" ? f.payload.kind : "timer";
		const attributes: SpanAttributes = {
			"psytogen.wait": name,
			"psytogen.wait.kind": kind,
		};
		if (typeof f.payload.until === "number") {
			attributes["psytogen.wait.until"] = new Date(
				f.payload.until,
			).toISOString();
		}
		if (kind === "guard" && typeof f.payload.reason === "string") {
			attributes["psytogen.wait.reason"] = f.payload.reason;
		}
		if (typeof waitEnded?.payload.worker === "string") {
			attributes["psytogen.worker"] = waitEnded.payload.worker;
		}
		if (typeof waitEnded?.payload.took === "string") {
			attributes["psytogen.wait.took"] = waitEnded.payload.took;
		}
		if (waitEnded?.payload.timedOut === true) {
			attributes["psytogen.wait.timed_out"] = true;
		}
		Object.assign(attributes, erased(waitEnded));
		spans.push({
			id: spanIdOf(flowId, f.seq),
			parent: root,
			seq: f.seq,
			name: `wait ${name}`,
			kind: "wait",
			start: iso(f),
			...endAt(waitEnded),
			attributes,
			events: [],
		});
	}
	spans.sort((a, b) => a.seq - b.seq);

	return {
		traceId: traceIdOf(flowId),
		flow: flowName,
		id: flowId,
		last: iso(lastFact),
		spans: [flowSpan, ...spans],
	};
};

export const trace = (
	store: Store,
	flowId: string,
): Effect.Effect<Trace | undefined, StoreError> =>
	Effect.gen(function* () {
		const members = yield* family(store, flowId);
		const rows = new Map(
			(yield* store.rows(members.map((member) => member.id))).map((read) => [
				read.id,
				read,
			]),
		);
		const drawn = new Map<string, Trace>();
		for (const member of members) {
			const read = rows.get(member.id);
			if (read === undefined) continue;
			const top = member.facts.at(-1)?.seq ?? 0;
			const facts =
				top < read.head
					? [
							...member.facts,
							...(yield* store.load(member.id, {
								after: top,
								upTo: read.head,
							})),
						]
					: member.facts;
			const own = traceOf(
				member.id,
				facts,
				read.life.state === "ended" ? read.life.end.seq : undefined,
			);
			if (own !== undefined) drawn.set(member.id, own);
		}
		return nest(members, drawn);
	});

const nest = (
	[root, ...rest]: ReadonlyArray<FamilyMember>,
	drawn: ReadonlyMap<string, Trace>,
): Trace | undefined => {
	const top = root === undefined ? undefined : drawn.get(root.id);
	if (root === undefined || top === undefined) return undefined;
	const traces = new Map([[root.id, top]]);
	const spans = [...top.spans];
	let last = top.last;
	for (const member of rest) {
		const own = drawn.get(member.id);
		if (own === undefined) continue;
		traces.set(member.id, own);
		const parent =
			member.parent === undefined ? undefined : traces.get(member.parent.id);
		const step = parent?.spans.find(
			(span) =>
				span.kind === "step" &&
				span.attributes["psytogen.step"] === member.parent?.step,
		);
		const [flowSpan, ...others] = own.spans;
		const under = step ?? parent?.spans[0];
		if (flowSpan !== undefined) {
			const { id, ...fields } = flowSpan;
			spans.push(
				under === undefined ? flowSpan : { id, parent: under.id, ...fields },
				...others,
			);
		}
		if (Date.parse(own.last) > Date.parse(last)) last = own.last;
	}
	return rest.length === 0 ? top : { ...top, last, spans };
};

export const readTrace = (
	databaseUrl: string,
	flowId: string,
): Promise<Trace | undefined> =>
	Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(postgresStore(databaseUrl), (store) =>
				trace(store, flowId),
			),
		).pipe(Effect.mapError((error) => new Error(describeFailure(error)))),
	);

const nano = (time: string): string =>
	String(BigInt(Date.parse(time)) * 1_000_000n);

const otlpValue = (key: string, value: string | number | boolean): OtlpValue =>
	typeof value === "string"
		? { stringValue: value }
		: typeof value === "boolean"
			? { boolValue: value }
			: key === "psytogen.credits"
				? { doubleValue: value }
				: { intValue: String(value) };

const keyValues = (attributes: SpanAttributes): OtlpKeyValue[] =>
	Object.entries(attributes).map(([key, value]) => ({
		key,
		value: otlpValue(key, value),
	}));

export const toOtlp = (trace: Trace): OtlpTraces => ({
	resourceSpans: [
		{
			resource: { attributes: keyValues({ "service.name": trace.flow }) },
			scopeSpans: [
				{
					scope: { name: "psytogen" },
					spans: trace.spans.map(
						(span): OtlpSpan => ({
							traceId: trace.traceId,
							spanId: span.id,
							...(span.parent === undefined
								? {}
								: { parentSpanId: span.parent }),
							name: span.name,
							kind: 1,
							startTimeUnixNano: nano(span.start),
							endTimeUnixNano: nano(span.end ?? trace.last),
							attributes: keyValues({
								...span.attributes,
								...(span.end === undefined ? { "psytogen.open": true } : {}),
							}),
							events: span.events.map((event) => ({
								timeUnixNano: nano(event.time),
								name: event.name,
								attributes: keyValues(event.attributes),
							})),
							...(span.status === undefined
								? {}
								: { status: { code: 2, message: span.status.error } }),
						}),
					),
				},
			],
		},
	],
});

const KEYS = {
	request: ["resourceSpans"],
	resourceSpans: ["resource", "scopeSpans", "schemaUrl"],
	resource: ["attributes", "droppedAttributesCount", "entityRefs"],
	scopeSpans: ["scope", "spans", "schemaUrl"],
	scope: ["name", "version", "attributes", "droppedAttributesCount"],
	span: [
		"traceId",
		"spanId",
		"traceState",
		"parentSpanId",
		"flags",
		"name",
		"kind",
		"startTimeUnixNano",
		"endTimeUnixNano",
		"attributes",
		"droppedAttributesCount",
		"events",
		"droppedEventsCount",
		"links",
		"droppedLinksCount",
		"status",
	],
	event: ["timeUnixNano", "name", "attributes", "droppedAttributesCount"],
	status: ["code", "message"],
	keyValue: ["key", "value"],
	anyValue: [
		"stringValue",
		"boolValue",
		"intValue",
		"doubleValue",
		"arrayValue",
		"kvlistValue",
		"bytesValue",
	],
} as const;

const DECIMAL = /^\d+$/;
const INTEGER = /^-?\d+$/;
const hexDigits = (n: number) => new RegExp(`^[0-9a-fA-F]{${n}}$`);

export const otlpProblems = (doc: unknown): string[] => {
	const problems: string[] = [];
	const bad = (path: string, problem: string) =>
		problems.push(`${path}: ${problem}`);
	const object = (
		value: unknown,
		path: string,
		keys: ReadonlyArray<string>,
	): Readonly<Record<string, unknown>> | undefined => {
		const held = record(value);
		if (held === undefined) {
			bad(path, "not an object");
			return undefined;
		}
		for (const key of Object.keys(held)) {
			if (!keys.includes(key)) bad(path, `unknown key ${key}`);
		}
		return held;
	};
	const list = (value: unknown, path: string): ReadonlyArray<unknown> => {
		if (!Array.isArray(value)) {
			bad(path, "not an array");
			return [];
		}
		return value;
	};
	const anyValue = (value: unknown, path: string): void => {
		const held = object(value, path, KEYS.anyValue);
		if (held === undefined) return;
		if (Object.keys(held).length !== 1) bad(path, "not exactly one value");
		if ("stringValue" in held && typeof held.stringValue !== "string") {
			bad(path, "stringValue not a string");
		}
		if ("boolValue" in held && typeof held.boolValue !== "boolean") {
			bad(path, "boolValue not a boolean");
		}
		if (
			"intValue" in held &&
			!(typeof held.intValue === "string" && INTEGER.test(held.intValue))
		) {
			bad(path, "intValue not a decimal string");
		}
		if ("doubleValue" in held && typeof held.doubleValue !== "number") {
			bad(path, "doubleValue not a number");
		}
		if ("arrayValue" in held) {
			const values = record(held.arrayValue)?.values;
			list(values, `${path}.arrayValue.values`).forEach((each, i) => {
				anyValue(each, `${path}.arrayValue.values[${i}]`);
			});
		}
		if ("kvlistValue" in held) {
			attributes(
				record(held.kvlistValue)?.values,
				`${path}.kvlistValue.values`,
			);
		}
		if ("bytesValue" in held && typeof held.bytesValue !== "string") {
			bad(path, "bytesValue not a string");
		}
	};
	const attributes = (value: unknown, path: string): void => {
		list(value, path).forEach((each, i) => {
			const at = `${path}[${i}]`;
			const held = object(each, at, KEYS.keyValue);
			if (held === undefined) return;
			if (typeof held.key !== "string") bad(at, "key not a string");
			anyValue(held.value, `${at}.value`);
		});
	};
	const time = (value: unknown, path: string): void => {
		if (!(typeof value === "string" && DECIMAL.test(value))) {
			bad(path, "not a decimal string");
		}
	};
	const id = (value: unknown, n: number, path: string): void => {
		if (
			!(typeof value === "string" && hexDigits(n).test(value)) ||
			/^0+$/.test(value)
		) {
			bad(path, `not ${n} hex digits`);
		}
	};
	const span = (value: unknown, path: string): void => {
		const held = object(value, path, KEYS.span);
		if (held === undefined) return;
		id(held.traceId, 32, `${path}.traceId`);
		id(held.spanId, 16, `${path}.spanId`);
		if (held.parentSpanId !== undefined && held.parentSpanId !== "") {
			id(held.parentSpanId, 16, `${path}.parentSpanId`);
		}
		if (typeof held.name !== "string" || held.name === "") {
			bad(`${path}.name`, "not a name");
		}
		if (
			!(
				typeof held.kind === "number" &&
				Number.isInteger(held.kind) &&
				held.kind >= 0 &&
				held.kind <= 5
			)
		) {
			bad(`${path}.kind`, "not an integer 0-5");
		}
		time(held.startTimeUnixNano, `${path}.startTimeUnixNano`);
		time(held.endTimeUnixNano, `${path}.endTimeUnixNano`);
		const { startTimeUnixNano: start, endTimeUnixNano: end } = held;
		if (
			typeof start === "string" &&
			typeof end === "string" &&
			DECIMAL.test(start) &&
			DECIMAL.test(end) &&
			BigInt(end) < BigInt(start)
		) {
			bad(path, "ends before it starts");
		}
		attributes(held.attributes ?? [], `${path}.attributes`);
		list(held.events ?? [], `${path}.events`).forEach((each, i) => {
			const at = `${path}.events[${i}]`;
			const event = object(each, at, KEYS.event);
			if (event === undefined) return;
			time(event.timeUnixNano, `${at}.timeUnixNano`);
			if (typeof event.name !== "string") bad(`${at}.name`, "not a string");
			attributes(event.attributes ?? [], `${at}.attributes`);
		});
		if (held.status !== undefined) {
			const status = object(held.status, `${path}.status`, KEYS.status);
			if (status === undefined) return;
			if (
				!(
					typeof status.code === "number" &&
					Number.isInteger(status.code) &&
					status.code >= 0 &&
					status.code <= 2
				)
			) {
				bad(`${path}.status.code`, "not an integer 0-2");
			}
			if (status.message !== undefined && typeof status.message !== "string") {
				bad(`${path}.status.message`, "not a string");
			}
		}
	};

	const request = object(doc, "", KEYS.request);
	if (request === undefined) return problems;
	list(request.resourceSpans, "resourceSpans").forEach((each, i) => {
		const path = `resourceSpans[${i}]`;
		const resourceSpans = object(each, path, KEYS.resourceSpans);
		if (resourceSpans === undefined) return;
		if (resourceSpans.resource !== undefined) {
			const resource = object(
				resourceSpans.resource,
				`${path}.resource`,
				KEYS.resource,
			);
			if (resource !== undefined) {
				attributes(resource.attributes ?? [], `${path}.resource.attributes`);
			}
		}
		list(resourceSpans.scopeSpans, `${path}.scopeSpans`).forEach((inner, j) => {
			const at = `${path}.scopeSpans[${j}]`;
			const scopeSpans = object(inner, at, KEYS.scopeSpans);
			if (scopeSpans === undefined) return;
			if (scopeSpans.scope !== undefined) {
				const scope = object(scopeSpans.scope, `${at}.scope`, KEYS.scope);
				if (scope !== undefined) {
					if (scope.name !== undefined && typeof scope.name !== "string") {
						bad(`${at}.scope.name`, "not a string");
					}
					attributes(scope.attributes ?? [], `${at}.scope.attributes`);
				}
			}
			list(scopeSpans.spans, `${at}.spans`).forEach((one, k) => {
				span(one, `${at}.spans[${k}]`);
			});
		});
	});
	return problems;
};

export const traceProblems = (doc: unknown): string[] => {
	const resourceSpans = record(doc)?.resourceSpans;
	if (!Array.isArray(resourceSpans)) return ["no resourceSpans list"];
	const spans: Array<Readonly<Record<string, unknown>>> = [];
	for (const each of resourceSpans) {
		const scopeSpans = record(each)?.scopeSpans;
		if (!Array.isArray(scopeSpans))
			return ["a resourceSpans with no scopeSpans list"];
		for (const inner of scopeSpans) {
			const held = record(inner)?.spans;
			if (!Array.isArray(held)) return ["a scopeSpans with no spans list"];
			for (const one of held) {
				const span = record(one);
				if (span === undefined) return ["a span that is not an object"];
				spans.push(span);
			}
		}
	}
	const problems: string[] = [];
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	const ids = new Set(spans.map((s) => text(s.spanId)));
	if (ids.size !== spans.length) problems.push("span ids not unique");
	if (new Set(spans.map((s) => text(s.traceId))).size !== 1) {
		problems.push("not exactly one traceId");
	}
	const parentOf = (s: Readonly<Record<string, unknown>>) =>
		s.parentSpanId === undefined || s.parentSpanId === ""
			? undefined
			: text(s.parentSpanId);
	if (spans.filter((s) => parentOf(s) === undefined).length !== 1) {
		problems.push("not exactly one span with no parent");
	}
	for (const s of spans) {
		const parent = parentOf(s);
		if (parent !== undefined && !ids.has(parent)) {
			problems.push(`${text(s.spanId)}: parent ${parent} not in the file`);
		}
		for (const value of [s.traceId, s.spanId, parent]) {
			const held = text(value);
			if (held !== held.toLowerCase()) problems.push(`${held}: not lower case`);
		}
	}
	return problems;
};
