import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { Caller, stage } from "./door.js";
import { FlowFailed, flow, replay, runFlow, signal, step } from "./flow.js";
import { memoryStore } from "./memory.js";
import { hasRole, rule } from "./rule.js";
import { inStep, refuse, service } from "./service.js";
import type { Store } from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) =>
	Effect.runPromise(Effect.result(effect));

const stepsOf = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id))).flatMap((fact) =>
		fact.kind === "step_started" || fact.kind === "step_completed"
			? [[fact.kind, fact.payload.step]]
			: [],
	);

describe("a flow's may", () => {
	it("is asked inside each live step, after its step_started and before its effect, before each attempt of a step given attempts, never for a step the journal answers: refused, the step records the refusal as its answer and fails StepRefused, which uncaught ends the flow, a re-run and a replay reading it refused, the gate not asked", async () => {
		const gate = { open: true, asked: 0 };
		const ran: string[] = [];
		const may = Effect.suspend(() => {
			gate.asked += 1;
			return gate.open
				? Effect.void
				: Effect.fail({ reason: "closed", next: "ask later" });
		});
		const effect = (name: string) =>
			Effect.sync(() => {
				ran.push(name);
				return { result: name };
			});
		let tried = 0;
		const definition = flow(
			"gated",
			() =>
				Effect.gen(function* () {
					yield* step("a", effect("a"));
					yield* step(
						"b",
						Effect.suspend(() => {
							tried += 1;
							if (tried === 1) return Effect.fail(new Error("once"));
							gate.open = false;
							return effect("b");
						}),
						{ attempts: 2 },
					);
					yield* step("c", effect("c"));
					return "done";
				}),
			{ version: "1", input: Schema.Undefined, may: () => may },
		);
		const store = memoryStore();
		const id = "gated:1";
		const first = await run(
			runFlow(definition, { store, id, input: undefined, worker: "w" }),
		);
		expect(first).toMatchObject({
			_tag: "Failure",
			failure: new FlowFailed({
				id,
				error: 'step "c" of gated was refused: closed; next: ask later',
			}),
		});
		expect(gate.asked).toBe(4);
		expect(ran).toEqual(["a", "b"]);
		expect(await stepsOf(store, id)).toEqual([
			["step_started", "a"],
			["step_completed", "a"],
			["step_started", "b"],
			["step_completed", "b"],
			["step_started", "c"],
			["step_completed", "c"],
		]);
		const journal = await Effect.runPromise(store.load(id));
		expect(
			journal.find(
				(fact) => fact.kind === "step_completed" && fact.payload.step === "c",
			)?.payload,
		).toMatchObject({
			result: null,
			entities: [],
			refused: { reason: "closed", next: "ask later" },
		});
		gate.open = true;
		expect(
			await run(
				runFlow(definition, { store, id, input: undefined, worker: "w" }),
			),
		).toMatchObject({ _tag: "Failure", failure: { _tag: "FlowFailed" } });
		expect(
			(await Effect.runPromise(replay(definition, { store, id }))).divergence,
		).toBeUndefined();
		expect(gate.asked).toBe(4);
		expect(ran).toEqual(["a", "b"]);
	});

	it("a step given attempts whose gate closes after a failed attempt refuses the next: its effect not run again, the refusal the step's answer", async () => {
		const gate = { open: true, asked: 0 };
		let tried = 0;
		const definition = flow(
			"retried",
			() =>
				step(
					"b",
					Effect.suspend(() => {
						tried += 1;
						gate.open = false;
						return Effect.fail(new Error("once"));
					}),
					{ attempts: 3 },
				),
			{
				version: "1",
				input: Schema.Undefined,
				may: () =>
					Effect.suspend(() => {
						gate.asked += 1;
						return gate.open
							? Effect.void
							: Effect.fail({ reason: "closed", next: "ask later" });
					}),
			},
		);
		const store = memoryStore();
		const id = "retried:1";
		expect(
			await run(
				runFlow(definition, { store, id, input: undefined, worker: "w" }),
			),
		).toMatchObject({
			_tag: "Failure",
			failure: new FlowFailed({
				id,
				error: 'step "b" of retried was refused: closed; next: ask later',
			}),
		});
		expect(tried).toBe(1);
		expect(gate.asked).toBe(2);
		expect(await stepsOf(store, id)).toEqual([
			["step_started", "b"],
			["step_completed", "b"],
		]);
	});

	it("a refusal the body catches is the step's answer on every resume, the gate not asked again however it would answer now, and the starter's role it read is recorded on its step's record when it differs from the last recorded", async () => {
		const roles: Record<string, string | null> = { ada: "staff" };
		let asked = 0;
		const staff = rule(hasRole("staff"));
		const talk = service({
			name: "talk",
			description: "Refuses a caller who is not staff.",
			input: Schema.Struct({}),
			run: () =>
				Effect.gen(function* () {
					asked += 1;
					if (!staff(yield* Caller, {})) {
						return yield* refuse("not staff", "ask an admin");
					}
					return true;
				}),
		});
		const roleOf = (id: string) => Effect.sync(() => roles[id] ?? null);
		const definition = flow(
			"roled",
			(_, { waitFor }) =>
				Effect.gen(function* () {
					yield* step("a", Effect.succeed({ result: 1 }));
					yield* step(
						"b",
						Effect.sync(() => {
							roles.ada = null;
							return { result: 2 };
						}),
					);
					const said = yield* step("c", Effect.succeed({ result: "ran" })).pipe(
						Effect.catchTag("StepRefused", (refused) =>
							Effect.succeed(refused.message),
						),
					);
					yield* waitFor("go");
					return said;
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { go: { answer: "starter" } },
				may: () => inStep(talk, {}, roleOf),
			},
		);
		const store = memoryStore();
		const id = "roled:1";
		const start = {
			store,
			id,
			input: undefined,
			worker: "w",
			by: "user:ada" as const,
		};
		expect(await run(runFlow(definition, start))).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "go" },
		});
		expect(asked).toBe(3);
		roles.ada = "staff";
		await Effect.runPromise(
			signal(store, definition, id, "go", undefined).pipe(sentBy("ada")),
		);
		expect(await run(runFlow(definition, start))).toMatchObject({
			_tag: "Success",
			success: 'step "c" of roled was refused: not staff; next: ask an admin',
		});
		expect(asked).toBe(3);
		const journal = await Effect.runPromise(store.load(id));
		expect(
			journal.flatMap((fact) =>
				fact.kind === "step_completed"
					? [[fact.payload.step, fact.payload.role]]
					: [],
			),
		).toEqual([
			["a", "staff"],
			["b", undefined],
			["c", null],
		]);
		expect(
			(await Effect.runPromise(replay(definition, { store, id }))).divergence,
		).toBeUndefined();
	});

	it("a may whose service stages a write dies naming the step, its effect not run and nothing of the step recorded but its start", async () => {
		const ran: string[] = [];
		const writes = service({
			name: "writes",
			description: "Stages a write each time it is asked.",
			input: Schema.Struct({}),
			run: () =>
				Effect.as(
					stage({ entityId: "Log:1", facts: [{ type: "Asked" }] }),
					true,
				),
		});
		const definition = flow(
			"writing",
			() =>
				Effect.gen(function* () {
					yield* step(
						"a",
						Effect.sync(() => {
							ran.push("a");
							return { result: 1 };
						}),
					);
				}),
			{ version: "1", input: Schema.Undefined, may: () => inStep(writes, {}) },
		);
		const store = memoryStore();
		const id = "writing:1";
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(definition, { store, id, input: undefined, worker: "w" }),
			),
		);
		expect(
			Exit.isFailure(exit) ? String(Cause.squash(exit.cause)) : "succeeded",
		).toContain('writing: its may wrote or spent in step "a"');
		expect(ran).toEqual([]);
		expect(await stepsOf(store, id)).toEqual([["step_started", "a"]]);
		expect(await Effect.runPromise(store.load("Log:1"))).toEqual([]);
	});
});
