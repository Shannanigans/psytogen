import { readFileSync } from "node:fs";
import type { AnyFlow, Fact, PostgresStore } from "@psytogen/flow";
import {
	memoryStore,
	refuse,
	runService,
	service,
	spend,
} from "@psytogen/flow";
import { Context, Effect, Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TooManyRequests } from "./caps.js";
import {
	measureRequest,
	nameRoute,
	nameTools,
	nameTypedCalls,
} from "./export-telemetry.js";
import {
	countInstances,
	countInstancesBy,
	countRefusal,
	METRICS,
	measure,
	measured,
	measureFromNow,
	measureNoMore,
	metricsOn,
	nameInMetrics,
	SECONDS,
	spendCounted,
} from "./metrics.js";
import { wordsOf } from "./refusal.js";

let registry: ReturnType<typeof measureFromNow>;

beforeEach(() => {
	registry = measureFromNow();
});
afterEach(() => measureNoMore());

const series = () =>
	[...registry.values()].map(({ id, attributes }) => {
		const { unit: _, ...labels } = attributes as Record<string, string>;
		return [id, labels] as const;
	});

const totalOf = (id: string) =>
	[...registry.values()]
		.filter((each) => each.id === id)
		.reduce((sum, { hooks }) => {
			const { count, value } = hooks.get(Context.empty()) as {
				count?: number;
				value?: number;
			};
			return sum + Number(count ?? value);
		}, 0);

const answered = (method: string, url: string | undefined, path?: string) =>
	measureRequest(
		{
			method,
			params: { path, id: "ada@example.com" },
			routeOptions: { url },
		},
		{ statusCode: 200, elapsedTime: 12 },
	);

const toolCalled = (name: string) =>
	measureRequest(
		{
			method: "POST",
			body: { method: "tools/call", params: { name } },
			routeOptions: { url: "/mcp" },
		},
		{ statusCode: 200, elapsedTime: 12 },
	);

test("a request is measured by the route that took it: an id, a path no route takes and a call no router holds add no word", async () => {
	nameRoute({ method: ["GET", "HEAD"], url: "/orders/:id" });
	nameTypedCalls({ _def: { procedures: { "order.get": {} } } });
	for (let each = 0; each < 10_000; each += 1)
		await answered("GET", undefined, `/person-${each}`);
	await answered("GET", "/orders/:id");
	await answered("GET", "/trpc/:path", "order.get");
	await answered("GET", "/trpc/:path", "order.get,order.get");
	await answered("GET", "/trpc/:path", "ada@example.com");
	nameTools([{ name: "order_get" }]);
	await toolCalled("order_get");
	await toolCalled("ada@example.com");
	expect(series().map(([, labels]) => labels.route)).toEqual([
		"no route",
		"GET /orders/:id",
		"order.get",
		"a batch of typed calls",
		"other",
		"POST /mcp order_get",
	]);
});

test("no label of any metric says a word outside its list, whatever it is given", () => {
	for (const [name, { labels }] of Object.entries(METRICS))
		measure(
			name as "psytogen.refusals",
			1,
			Object.fromEntries(
				labels.map((label) => [label, "ada@example.com"]),
			) as never,
		);
	expect(series()).toHaveLength(Object.keys(METRICS).length);
	for (const [, labels] of series())
		for (const word of Object.values(labels)) expect(word).toBe("other");
});

test("a refusal past a cap is counted once, where its reader is told", () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	wordsOf(new TooManyRequests("ada@example.com sent too many"));
	countRefusal("conflict");
	log.mockRestore();
	expect(series()).toEqual([
		["psytogen.refusals", { kind: "too many" }],
		["psytogen.refusals", { kind: "conflict" }],
	]);
});

const ID = "Order.fulfil:ada@example.com";

test("a worker's store measures each step and each model's call as its facts land, by the flow alone", async () => {
	nameInMetrics("model", ["default"]);
	const inner = memoryStore() as unknown as PostgresStore;
	const store = measured(inner, ["Order.fulfil" satisfies AnyFlow["name"]]);
	const cost = { model: "default", input: 7, output: 3, credits: 2 };
	const append = (facts: readonly Record<string, unknown>[], entityId = ID) =>
		Effect.runPromise(
			store.append([
				{ entityId, facts: facts as never, fence: "free" } as never,
			]),
		) as Promise<readonly Fact[]>;
	await append([{ type: "step_started", step: "erase ada", worker: "w" }]);
	await append([
		{ type: "step_attempted", step: "erase ada", attempt: 1, error: "x" },
	]);
	await append([
		{ type: "step_attempted", step: "last", attempt: 1, error: "x" },
		{ type: "step_failed", step: "last", attempts: 1, error: "x" },
	]);
	await append([
		{ type: "step_completed", step: "erase ada", result: null, cost },
	]);
	await append([{ type: "priced", cost }], "Order:ada@example.com");
	expect([
		totalOf("psytogen.steps.retried"),
		totalOf("psytogen.model.credits"),
	]).toEqual([1, 2]);
	const flow = "Order.fulfil";
	const model = { flow, model: "default" };
	expect(series()).toEqual([
		["psytogen.steps.started", { flow }],
		["psytogen.steps.retried", { flow }],
		["psytogen.step.duration", { flow, outcome: "completed" }],
		["psytogen.model.calls", model],
		["psytogen.model.tokens", { ...model, direction: "input" }],
		["psytogen.model.tokens", { ...model, direction: "output" }],
		["psytogen.model.credits", model],
	]);
});

test("what a service spends on a model for a surface is counted, of no flow, and kept when it refuses", async () => {
	nameInMetrics("model", ["default"]);
	const search = service({
		name: "search",
		description: "Searches.",
		input: Schema.Struct({}),
		run: () =>
			Effect.andThen(
				spend({
					model: "default",
					reason: "r",
					answered: "default",
					input: 7,
					output: 0,
					credits: 2,
				}),
				refuse("no", "later"),
			),
	});
	const run = (svc: typeof search) =>
		Effect.runPromiseExit(
			runService(
				svc,
				{},
				{ source: "command", user: undefined },
				memoryStore(),
			),
		);
	await spendCounted(search, run);
	const labels = { flow: "no flow", model: "default" };
	expect(series().slice(0, 2)).toEqual([
		["psytogen.model.calls", labels],
		["psytogen.model.tokens", { ...labels, direction: "input" }],
	]);
	expect(totalOf("psytogen.model.credits")).toBe(2);
});

test("the instances of flows no code names are one sum, one ended is 0, and a count that hangs holds the sender 2 s at most", async () => {
	const rows = [
		{ flow: "Old.one", state: "waiting", count: 2 },
		{ flow: "Old.two", state: "waiting", count: 3 },
	];
	const by = (answer: Effect.Effect<unknown>) =>
		countInstancesBy((() => answer) as never);
	by(Effect.succeed(rows));
	await Effect.runPromise(countInstances);
	expect(series()).toEqual([
		["psytogen.instances", { flow: "other", state: "waiting" }],
	]);
	expect(totalOf("psytogen.instances")).toBe(5);
	by(Effect.succeed([]));
	await Effect.runPromise(countInstances);
	expect(totalOf("psytogen.instances")).toBe(0);
	by(Effect.uninterruptible(Effect.sleep(4_000)));
	const from = performance.now();
	await Effect.runPromise(countInstances);
	countInstancesBy(undefined);
	expect(performance.now() - from).toBeLessThan(3_000);
});

test("with nothing exported nothing is measured, and the worker's store is its own", async () => {
	measureNoMore();
	expect(metricsOn()).toBe(false);
	const inner = memoryStore() as unknown as PostgresStore;
	expect(measured(inner, ["Order.fulfil"])).toBe(inner);
	await answered("GET", "/orders/:id");
	expect(registry.size).toBe(0);
});

test("the reference states every metric as `METRICS` does, and no other", () => {
	const text = readFileSync(
		new URL("../../cli/reference/topics/project-telemetry.md", import.meta.url),
		"utf8",
	).replace(/\s+/g, " ");
	for (const [name, { form, unit, labels, says }] of Object.entries(METRICS)) {
		const words = labels.map((label) => `\`${label}\``).join(", ") || "none";
		expect(text).toContain(
			`- \`${name}\` (${form}, ${unit === "s" ? "seconds" : "a count"}; ${words}): ${says}`,
		);
	}
	expect(text.match(/- `psytogen\.[a-z.]+` \(/g)).toHaveLength(
		Object.keys(METRICS).length,
	);
	expect(text).toContain(SECONDS.join(", "));
});
