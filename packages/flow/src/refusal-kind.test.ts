import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { AT } from "../test/fixtures/callers.ts";
import type { Calling } from "./door.js";
import { flow, runFlow, step } from "./flow.js";
import { memoryStore } from "./memory.js";
import { scriptedModel } from "./model.js";
import { agentTool, inStep, refuse, runService, service } from "./service.js";
import type { Store } from "./store.js";
import { ask, offer, type Refusal, type RefusalKind } from "./tool.js";

const KINDS: ReadonlyArray<RefusalKind> = [
	"forbidden",
	"not found",
	"conflict",
	"invalid",
	"unavailable",
];

const ADA: Calling = { source: "trpc", address: AT, user: { id: "ada" } };

const refusing = (kind: RefusalKind | undefined) =>
	service({
		name: "refusing",
		description: "Refuses every caller.",
		input: Schema.Struct({}),
		run: () => refuse("no", "ask later", kind),
	});

const failing = (value: Refusal) =>
	service({
		name: "failing",
		description: "Fails with the value it is given.",
		input: Schema.Struct({}),
		run: () => Effect.fail(value),
	});

const failureOf = async <A, E>(effect: Effect.Effect<A, E>) => {
	const exit = await Effect.runPromise(Effect.exit(effect));
	return Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
};

const inFlow = (kind: RefusalKind | undefined, store: Store, id: string) =>
	runFlow(
		flow(
			"Probe.flipped",
			() => Effect.flip(step("s", inStep(refusing(kind), {}))),
			{
				version: "1",
				input: Schema.Struct({}),
			},
		),
		{ store, id, input: {}, worker: "w", by: "user:ada" },
	);

describe("a refusal's kind", () => {
	it("refuse(reason, next, kind) fails a run with the three fields, each kind as given", async () => {
		for (const kind of KINDS) {
			const failure = await failureOf(
				runService(refusing(kind), {}, ADA, memoryStore()),
			);
			expect(failure).toEqual({ reason: "no", next: "ask later", kind });
			expect(Object.keys(failure as object)).toEqual([
				"reason",
				"next",
				"kind",
			]);
		}
	});

	it("a refusal naming no kind is handed on as its two fields alone, as before", async () => {
		const failure = await failureOf(
			runService(refusing(undefined), {}, ADA, memoryStore()),
		);
		expect(Object.keys(failure as object)).toEqual(["reason", "next"]);
		const value = await Effect.runPromise(
			inFlow(undefined, memoryStore(), "Probe.flipped:none"),
		);
		expect(Object.keys(value as object).sort()).toEqual(["next", "reason"]);
	});

	it("a refusal a service fails with by hand keeps its kind, and one also carrying a tag is handed on as its three fields", async () => {
		expect(
			await failureOf(
				runService(
					failing({ reason: "taken", next: "pick another", kind: "conflict" }),
					{},
					ADA,
					memoryStore(),
				),
			),
		).toEqual({ reason: "taken", next: "pick another", kind: "conflict" });
		const tagged = {
			_tag: "StaleWrite",
			entityId: "x",
			seq: 1,
			reason: "gone",
			next: "look again",
			kind: "not found",
		} as Refusal;
		const told = await Effect.runPromise(
			runService(failing(tagged), {}, ADA, memoryStore()).pipe(
				Effect.catchTag(["StaleWrite", "StoreError"], () =>
					Effect.succeed("store"),
				),
				Effect.match({
					onFailure: (refusal: Refusal) => refusal,
					onSuccess: (value) => value,
				}),
			),
		);
		expect(told).toEqual({
			reason: "gone",
			next: "look again",
			kind: "not found",
		});
	});

	it("survives a service yielding another's refused run", async () => {
		const outer = service({
			name: "outer",
			description: "Runs refusing.",
			input: Schema.Struct({}),
			run: () => refusing("not found").run({}),
		});
		expect(await failureOf(runService(outer, {}, ADA, memoryStore()))).toEqual({
			reason: "no",
			next: "ask later",
			kind: "not found",
		});
	});

	it("inStep fails its effect with the refusal's kind", async () => {
		for (const kind of KINDS) {
			expect(
				await Effect.runPromise(
					inFlow(kind, memoryStore(), `Probe.flipped:${kind}`),
				),
			).toEqual({ reason: "no", next: "ask later", kind });
		}
	});

	it("a step its refusal fails records the refusal's words alone, whatever its kind", async () => {
		const store = memoryStore();
		const id = "Probe.stepped:1";
		await Effect.runPromise(
			Effect.exit(
				runFlow(
					flow(
						"Probe.stepped",
						() =>
							step("s", inStep(refusing("unavailable"), {}), {
								attempts: 1,
								final: true,
							}),
						{ version: "1", input: Schema.Struct({}) },
					),
					{ store, id, input: {}, worker: "w", by: "user:ada" },
				),
			),
		);
		const failed = (await Effect.runPromise(store.load(id))).find(
			(fact) => fact.kind === "step_failed",
		);
		expect(failed?.payload.error).toBe("no; next: ask later");
	});

	it("an agent's tool tells the model the refusal's words alone, the same for every kind and for none", async () => {
		const answers = [];
		for (const kind of [undefined, ...KINDS]) {
			const tools = [agentTool(refusing(kind))];
			const asking = offer(
				flow(
					"Probe.asking",
					() =>
						ask(
							"a",
							scriptedModel([{ tool: { name: "refusing", input: {} } }]),
							{ prompt: "p", tools },
						),
					{ version: "1", input: Schema.Struct({}) },
				),
				tools,
			);
			const store = memoryStore();
			const id = `Probe.asking:${kind ?? "none"}`;
			await Effect.runPromise(
				runFlow(asking, { store, id, input: {}, worker: "w", by: "user:ada" }),
			);
			answers.push(
				(await Effect.runPromise(store.load(id))).find(
					(fact) =>
						fact.kind === "step_completed" &&
						fact.payload.step === "a/refusing",
				)?.payload.result,
			);
		}
		expect(answers[0]).toEqual({
			type: "tool_unavailable",
			id: "a/refusing",
			name: "refusing",
			reason: "no",
			next: "ask later",
		});
		for (const answer of answers) expect(answer).toEqual(answers[0]);
	});
});
