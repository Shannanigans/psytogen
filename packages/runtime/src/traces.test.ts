import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Fact, PostgresStore, Store, Write } from "@psytogen/flow";
import { Costs } from "@psytogen/flow";
import { keyed } from "@psytogen/flow/separators";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { nameInMetrics } from "./metrics.js";
import {
	ATTRIBUTES,
	attributesOf,
	callTraced,
	drawn,
	droppedSpans,
	EVENT_ATTRIBUTES,
	EVENTS,
	holdAgain,
	joinRequest,
	MOST_UNSENT,
	SPANS,
	TRACES_SENT,
	takeSpans,
	traced,
	traceFromNow,
	traceNoMore,
	traceRequest,
	unsentSpans,
} from "./traces.js";

afterEach(() => {
	traceNoMore();
	vi.restoreAllMocks();
});

const journal = () => {
	const held = new Map<string, Fact[]>();
	const loads: string[] = [];
	let clock = 1_000;
	const store = {
		append: (writes: readonly Write[]) =>
			Effect.sync(() =>
				writes.flatMap(({ entityId, facts }) => {
					const own = held.get(entityId) ?? [];
					held.set(entityId, own);
					return facts.map(({ type, ...payload }) => {
						clock += 10;
						const fact = {
							entityId,
							seq: own.length + 1,
							kind: type,
							payload,
							recordedAt: new Date(clock),
						} as unknown as Fact;
						own.push(fact);
						return fact;
					});
				}),
			),
		load: (id: string, range?: { upTo?: number }) =>
			Effect.sync(() => {
				loads.push(id);
				return (held.get(id) ?? []).filter(
					({ seq }) => seq <= (range?.upTo ?? Number.POSITIVE_INFINITY),
				);
			}),
	} as unknown as PostgresStore;
	return { store, held, loads };
};

const ORDER = "Order.fulfil:1";
const CHILD = "Order.ship:1";
const FLOWS = [
	{
		name: "Order.fulfil",
		waits: { paid: { answer: "anyone" } },
		tools: [{ name: "look" }],
	},
	{ name: "Order.ship", waits: {} },
	{ name: "Order.back", waits: { "sent-back": { answer: "anyone" } } },
] as const;
const fact = (type: string, more: object = {}) => ({ type, ...more });
const one = (store: Store, id: string, ...facts: ReturnType<typeof fact>[]) =>
	Effect.runPromise(store.append([{ entityId: id, facts }]));

const sent = () => takeSpans().map(drawn);
type Sent = ReturnType<typeof drawn>;
const says = (span: Sent | undefined, key: string) =>
	Object.values(
		span?.attributes.find((each) => each.key === key)?.value ?? {},
	)[0];

const settled = (many: number) =>
	vi.waitFor(() => expect(unsentSpans()).toBe(many));

const inRequest = async (
	headers: Record<string, string>,
	run: () => Promise<unknown>,
	url = "/orders",
) => {
	const request = { headers, routeOptions: { url } };
	await new Promise<void>((done, fail) =>
		joinRequest()(request, undefined, () => {
			run().then(() => done(), fail);
		}),
	);
	traceRequest(request, "POST /orders", { statusCode: 200, elapsedTime: 5 });
};

const begin = (store: Store) =>
	callTraced(
		{ name: "Order.place", run: () => Effect.void },
		store,
		(_service, through) =>
			through.append([
				{
					entityId: ORDER,
					facts: [fact("flow_started", { flow: "Order.fulfil", version: "1" })],
				},
			]) as Effect.Effect<unknown, never>,
	);

test("a request, the service it calls, the flow that starts, its steps, wait and child are one trace", async () => {
	nameInMetrics("route", ["POST /orders"]);
	nameInMetrics("model", ["stand-in"]);
	traceFromNow(1);
	const { store } = journal();
	await inRequest({}, () => Effect.runPromise(begin(store)));
	const worker = traced(store, FLOWS);
	await one(worker, ORDER, fact("step_started", { step: "turn-1" }));
	await one(
		worker,
		ORDER,
		fact("step_attempted", {
			step: "turn-1",
			attempt: 1,
			error: "secret text",
		}),
	);
	await one(
		worker,
		ORDER,
		fact("step_completed", {
			step: "turn-1",
			result: { type: "tool_chosen", name: "look", input: "secret text" },
			cost: { model: "stand-in", input: 7, output: 3, credits: 0.5 },
		}),
	);
	await one(worker, ORDER, fact("step_started", { step: "turn-1/look" }));
	await Effect.runPromise(
		worker.append([
			{
				entityId: ORDER,
				facts: [
					fact("step_completed", { step: "turn-1/look", result: "secret" }),
				],
			},
			{
				entityId: CHILD,
				facts: [fact("flow_started", { flow: "Order.ship", parent: ORDER })],
			},
		]),
	);
	await one(worker, CHILD, fact("flow_failed", { error: "secret text" }));
	await one(
		worker,
		ORDER,
		fact("wait_started", { name: "paid", kind: "signal" }),
	);
	await one(
		worker,
		ORDER,
		fact("wait_ended", { name: "paid", payload: "secret", timedOut: true }),
	);
	await one(worker, ORDER, fact("flow_completed", { result: "secret" }));
	await settled(7);
	const spans = sent();
	expect(JSON.stringify(spans)).not.toContain("secret");
	expect(new Set(spans.map(({ traceId }) => traceId)).size).toBe(1);
	const of = (name: string) => spans.find((span) => span.name === name);
	const over = (name: string) =>
		spans.find(({ spanId }) => spanId === of(name)?.parentSpanId)?.name;
	expect(over("service Order.place")).toBe("POST /orders");
	expect(over("flow Order.fulfil")).toBe("service Order.place");
	for (const name of ["step turn", "step turn/look", "wait paid"])
		expect(over(name)).toBe("flow Order.fulfil");
	expect(over("flow Order.ship")).toBe("step turn/look");
	expect(of("POST /orders")).not.toHaveProperty("parentSpanId");
	expect(says(of("step turn"), "psytogen.model")).toBe("stand-in");
	expect(says(of("step turn"), "psytogen.tokens.input")).toBe("7");
	expect(says(of("step turn"), "psytogen.credits")).toBe(0.5);
	expect(says(of("step turn/look"), "psytogen.tool")).toBe(true);
	expect(says(of("wait paid"), "psytogen.wait.timed_out")).toBe(true);
	expect(of("step turn")?.events.map(({ name }) => name)).toEqual([
		"attempt failed",
	]);
	expect(of("flow Order.ship")?.status).toEqual({ code: 2 });
	expect(
		Number(of("step turn")?.endTimeUnixNano) -
			Number(of("step turn")?.startTimeUnixNano),
	).toBe(20_000_000);
});

test("a worker started afresh ends a step another began at its own start, in the same trace", async () => {
	traceFromNow(1);
	const { store, held, loads } = journal();
	await one(
		traced(store, FLOWS),
		ORDER,
		fact("flow_started", {}),
		fact("step_started", { step: "pack" }),
	);
	await vi.waitFor(() => expect(held.get(ORDER)).toHaveLength(2));
	traceNoMore();
	traceFromNow(1);
	await one(
		traced(store, FLOWS),
		ORDER,
		fact("step_completed", { step: "pack" }),
	);
	await settled(1);
	const [span] = sent();
	expect(loads).toEqual([ORDER]);
	expect(Number(span?.endTimeUnixNano) - Number(span?.startTimeUnixNano)).toBe(
		10_000_000,
	);
});

test("nothing is sent of a trace not chosen, and a flow it started says so", async () => {
	traceFromNow(0.5);
	vi.spyOn(Math, "random").mockReturnValue(0.9);
	const { store, held } = journal();
	await inRequest({}, () => Effect.runPromise(begin(store)));
	expect(held.get(ORDER)?.[0]?.payload.trace).toMatchObject({ sent: false });
	const worker = traced(store, FLOWS);
	await one(worker, ORDER, fact("flow_completed"));
	await new Promise((done) => setTimeout(done, 20));
	expect(unsentSpans()).toBe(0);
});

test("a caller's trace is in no fact and no span, nor is one an earlier fact holds", async () => {
	traceFromNow(1);
	const { store, held } = journal();
	const theirs = "ada0ada0".repeat(4);
	const traceparent = `00-${theirs}-${"b".repeat(16)}-01`;
	await inRequest({ traceparent, tracestate: `ada=${theirs}` }, () =>
		Effect.runPromise(begin(store)),
	);
	const worker = traced(store, FLOWS);
	await one(worker, ORDER, fact("flow_completed"));
	held.set(CHILD, []);
	await one(store, CHILD, fact("flow_started", { traceparent }));
	await one(worker, CHILD, fact("flow_completed"));
	await settled(4);
	expect(JSON.stringify(held.get(ORDER))).not.toContain(theirs);
	expect(JSON.stringify(sent())).not.toMatch(/(?:ada0){2}|b{16}/);
});

test("a flow no request started has a trace its start records, which another worker goes on with", async () => {
	traceFromNow(1);
	const { store } = journal();
	await one(
		traced(store, FLOWS),
		ORDER,
		fact("flow_started"),
		fact("step_started", { step: "a" }),
		fact("step_completed", { step: "a" }),
	);
	await settled(1);
	const [step] = sent();
	vi.resetModules();
	const other = await import("./traces.js");
	other.traceFromNow(1);
	await one(other.traced(store, FLOWS), ORDER, fact("flow_completed"));
	await vi.waitFor(() => expect(other.unsentSpans()).toBe(1));
	const [flow] = other.takeSpans().map(other.drawn);
	other.traceNoMore();
	expect(step?.traceId).toBe(flow?.traceId);
	expect(step?.parentSpanId).toBe(flow?.spanId);
});

test("with no trace sent the store is the worker's own and a start is written as it was", async () => {
	const { store, held } = journal();
	expect(traced(store, FLOWS)).toBe(store);
	await inRequest({}, () => Effect.runPromise(begin(store)));
	expect(held.get(ORDER)?.[0]?.payload).not.toHaveProperty("trace");
	expect(unsentSpans()).toBe(0);
});

const all = Object.keys(ATTRIBUTES) as (keyof typeof ATTRIBUTES)[];

test("no attribute outside the list is sent, and none holds more than its list allows", () => {
	const given = Object.fromEntries(
		[...Object.keys(ATTRIBUTES), "user.id", "psytogen.error"].map((key) => [
			key,
			key === "psytogen.step" || key === "psytogen.wait"
				? keyed("mail", "ada@example.com")
				: "ada@example.com",
		]),
	);
	expect(JSON.stringify(attributesOf(given, all))).not.toMatch(
		/ada|example|user\.id|psytogen\.error/,
	);
	expect(attributesOf({ "psytogen.tokens.input": Number.NaN }, all)).toEqual(
		[],
	);
});

test("a step is sent by the name its code writes out, never its key, and an offered tool's run by the tool's", () => {
	traceFromNow(1);
	traced(journal().store, FLOWS);
	const said = (what: "step" | "wait", name: string, flow = "Order.fulfil") =>
		attributesOf({ [`psytogen.${what}`]: name, "psytogen.flow": flow }, [
			`psytogen.${what}`,
		])[0]?.value.stringValue;
	expect(said("step", keyed("mail", undefined))).toBe("mail");
	for (const key of [3, "3-1", "ada@example.com", "Ada Lovelace", "ada/look#1"])
		for (const what of ["step", "wait"] as const)
			expect(said(what, keyed("mail", key))).toBe("mail");
	expect(said("step", "turn-3-1/look#2")).toBe("turn/look");
	expect(said("step", "request-3/run")).toBe("request/run");
	expect(said("step", "answer-1/ada#1")).toBe("answer/*");
	for (const old of ["erase 1 ada@example.com", "due 1", "Ada Lovelace", ""])
		for (const what of ["step", "wait"] as const)
			expect(said(what, old)).toBe("*");
	expect(said("step", "mail ada/look")).toBe("*/look");
	expect(said("wait", "paid")).toBe("paid");
	expect(said("wait", "sent-back", "Order.back")).toBe("sent-back");
});

test("whatever a journal, a request and a service hold, a span says only what the code does", async () => {
	const PERSON = "ada@example.com 1985-12-10";
	const flows = [{ ...FLOWS[0], name: "Order.fulfil" }];
	const id = `Order.fulfil:${PERSON}`;
	nameInMetrics("route", ["POST /orders"]);
	traceFromNow(1);
	const { store } = journal();
	const cost = { model: PERSON, input: PERSON, output: 1, credits: PERSON };
	const held = {
		attempt: PERSON,
		by: PERSON,
		cost,
		error: PERSON,
		failure: PERSON,
		input: PERSON,
		instructions: PERSON,
		kind: PERSON,
		payload: PERSON,
		reason: PERSON,
		refused: { reason: PERSON },
		result: { type: "tool_chosen", name: PERSON, input: PERSON },
		snapshot: PERSON,
		timedOut: PERSON,
		version: PERSON,
	};
	const spends = {
		name: "Order.place",
		run: () =>
			Effect.andThen(
				Effect.flatMap(Effect.service(Costs), (costs) =>
					Effect.sync(() => costs.spend(cost as never)),
				),
				Effect.fail({ kind: PERSON, reason: PERSON, next: PERSON }),
			),
	};
	const request = { headers: { from: PERSON }, routeOptions: { url: "/o" } };
	await new Promise<void>((done) =>
		joinRequest()(request, undefined, () => {
			Effect.runPromise(
				callTraced(spends, store, (service) =>
					Effect.provideService(service.run(), Costs, { spend: () => {} }),
				).pipe(Effect.ignore),
			).then(done);
		}),
	);
	traceRequest(request, `GET /${PERSON}`, { statusCode: 500, elapsedTime: 1 });
	const worker = traced(store, flows);
	const steps = [
		"charge",
		keyed("mail", PERSON),
		`${keyed("ask", PERSON)}/look`,
		`charge/${PERSON}`,
		`erase 1 ${PERSON}`,
		"Ada Lovelace",
		`${PERSON}/look`,
	];
	await one(
		worker,
		id,
		fact("flow_started", held),
		...steps.flatMap((step) => [
			fact("step_started", { ...held, step }),
			fact("step_attempted", { ...held, step }),
			fact("answer_misfit", { ...held, step }),
			fact("step_failed", { ...held, step }),
			fact("step_completed", { ...held, step }),
		]),
		fact("wait_started", { ...held, name: keyed("rest", PERSON) }),
		fact("wait_ended", { ...held, name: keyed("rest", PERSON) }),
		fact("wait_started", { ...held, name: `rest 1 ${PERSON}` }),
		fact("wait_ended", { ...held, name: `rest 1 ${PERSON}` }),
		fact("run_failed", held),
		fact("flow_held", held),
		fact("flow_completed", held),
	);
	await settled(19);
	const spans = sent();
	const words = new Set<unknown>([
		...["other", "service Order.place", "flow Order.fulfil", "wait rest"],
		...["step charge", "step mail", "step ask/look", "step charge/*"],
		...["step *", "step */look", "wait *", "*", "*/look"],
		...["Order.place", "Order.fulfil", "rest"],
		...["charge", "mail", "ask/look", "charge/*"],
		...["completed", "refused"],
		...Object.keys(ATTRIBUTES),
		...EVENTS,
	]);
	const strings = (value: unknown): string[] =>
		typeof value === "string"
			? [value]
			: Object.values(value ?? {}).flatMap((each) =>
					typeof each === "object" || typeof each === "string"
						? strings(each)
						: [],
				);
	expect(
		strings(spans).filter(
			(said) =>
				!words.has(said) && !/^(?:[0-9a-f]{16}|[0-9a-f]{32}|\d+)$/.test(said),
		),
	).toEqual([]);
	const ids = spans.flatMap(({ traceId, spanId }) => [traceId, spanId]);
	for (const made of [id, `${id}\nflow`, `${id}\nstep\ncharge`]) {
		const hash = createHash("sha256").update(made).digest("hex");
		expect(ids.filter((each) => hash.startsWith(each))).toEqual([]);
	}
});

test("a service's spend on a model is an event of its span, and its refusal is its kind alone", async () => {
	traceFromNow(1);
	const { store } = journal();
	const spends = {
		name: "Order.search",
		run: () =>
			Effect.andThen(
				Effect.flatMap(Effect.service(Costs), (costs) =>
					Effect.sync(() =>
						costs.spend({ model: "a", input: 2, output: 1 } as never),
					),
				),
				Effect.fail({ kind: "not found", reason: "secret text", next: "" }),
			),
	};
	await inRequest({}, () =>
		Effect.runPromise(
			callTraced(spends, store, (service) =>
				Effect.provideService(service.run(), Costs, { spend: () => {} }),
			).pipe(Effect.ignore),
		),
	);
	const spans = sent();
	expect(JSON.stringify(spans)).not.toContain("secret");
	const service = spans.find(({ name }) => name === "service Order.search");
	expect(says(service, "psytogen.refusal")).toBe("not found");
	expect(service?.events.map(({ name }) => name)).toEqual(["model called"]);
});

test("spans the collector does not take are held to a bound", () => {
	traceFromNow(1);
	for (let k = 0; k < MOST_UNSENT + 10; k += 1)
		traceRequest({ routeOptions: {} }, "GET /x", {
			statusCode: 200,
			elapsedTime: 1,
		});
	expect(unsentSpans()).toBe(MOST_UNSENT);
	expect(droppedSpans()).toBe(10);
	const held = takeSpans();
	expect(held).toHaveLength(MOST_UNSENT);
	traceRequest({ routeOptions: {} }, "GET /x", {
		statusCode: 200,
		elapsedTime: 1,
	});
	holdAgain(held);
	expect(droppedSpans()).toBe(1);
	expect(takeSpans()[0]).toBe(held[1]);
});

test("what /health is asked sends no span, its service's neither", async () => {
	traceFromNow(1);
	const { store } = journal();
	await inRequest({}, () => Effect.runPromise(begin(store)), "/health");
	expect(unsentSpans()).toBe(0);
});

test("the reference states every span as `SPANS` does, and what an event may say", () => {
	const text = readFileSync(
		new URL("../../cli/reference/topics/project-telemetry.md", import.meta.url),
		"utf8",
	).replace(/\s+/g, " ");
	const listed = (names: readonly string[]) =>
		names.map((name) => `\`${name}\``).join(", ");
	for (const { name, from, attributes } of Object.values(SPANS))
		expect(text).toContain(
			`- \`${name}\`, read from ${from}: ${listed(attributes)}`,
		);
	expect(text).toContain(`Its events are ${listed(EVENTS)}`);
	expect(text).toContain(`may say ${listed(EVENT_ATTRIBUTES)}`);
	expect(text).toContain(`${MOST_UNSENT.toLocaleString("en")} spans`);
	expect(text).toContain(`${TRACES_SENT} unless given`);
});
