import { Deferred, Effect, Fiber, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.js";
import { family } from "./condition.js";
import { stage } from "./door.js";
import {
	endFlow,
	type FlowOptions,
	flow,
	GuardVerdict,
	guard,
	pause,
	replay,
	runFlow,
	signal,
	started,
	step,
	wait,
} from "./flow.js";
import { threadOf, userParty } from "./id.js";
import { memoryStore } from "./memory.js";
import { openRequest } from "./messages.js";
import {
	type Cut,
	type Migration,
	migrate,
	migration,
	snapshotOf,
} from "./migration.js";
import { REQUEST_WAIT, requestIdsOf } from "./request.js";
import type { AnyFlow } from "./runner.js";
import type { Fixed } from "./separators.js";
import type { Fact, NewFact, Store } from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
const ID = "Mig.a:1";
const NEXT = `${ID}#2`;
const MINUTE = 60_000;
const same = { "1": migration() };
const waits = {
	g: { answer: "anyone" as const, payload: GuardVerdict },
	m: { answer: "anyone" as const, payload: Schema.Unknown },
	retry: { answer: "anyone" as const },
	[REQUEST_WAIT]: { answer: "flow" as const, payload: Schema.Unknown },
};
const clocked = () => {
	const clock = { at: 1_000_000 };
	return { clock, store: memoryStore({ clock: () => clock.at }) };
};
const pass = (store: Store, definition: AnyFlow, id: string) =>
	Effect.match(
		runFlow(definition as never, {
			store,
			id,
			input: { who: "ada" } as never,
			worker: "w",
			interval: "1 millis",
		}),
		{
			onSuccess: (answer): unknown => answer,
			onFailure: (error) => {
				const { _tag, name } = error as { _tag: string; name?: string };
				return _tag === "Waiting" ? `waiting ${name}` : _tag;
			},
		},
	);
const names = (facts: ReadonlyArray<{ payload: Fact["payload"] }>) =>
	facts.map(({ payload }) => payload.step ?? payload.name);
const opened = (facts: ReadonlyArray<Fact>) =>
	facts[0]?.payload as unknown as {
		bounds?: ReadonlyArray<[string, number]>;
		requests?: ReadonlyArray<string>;
		snapshot: { passed: ReadonlyArray<Fact>; open: ReadonlyArray<Fact> };
	};
const send = (
	store: Store,
	of: AnyFlow,
	name: string,
	payload: unknown,
	id: string = ID,
) => signal(store, of, id, name, payload as never).pipe(sentBy("ada"));
const why = <A, E>(effect: Effect.Effect<A, E>) =>
	Effect.map(Effect.flip(effect), (error) => (error as Error).message);
const says = <const N>(name: Fixed<N>, result: unknown = name) =>
	step(name, Effect.succeed({ result }));

const charged = (
	version: string,
	fixed: () => boolean,
	options: Partial<FlowOptions<{ readonly who?: string | undefined }>> = {},
) =>
	flow(
		"Mig.a",
		(_) =>
			Effect.gen(function* () {
				yield* step("open", Effect.fail("shut"), { attempts: 1 }).pipe(
					Effect.catch(() => Effect.void),
				);
				yield* step(
					"price",
					Effect.gen(function* () {
						yield* stage({
							entityId: "order-1",
							facts: [{ type: "priced" }],
						});
						return { result: fixed() ? 10 : -1 };
					}),
				);
				return yield* step(
					"charge",
					Effect.suspend(() =>
						fixed() ? Effect.succeed({ result: "paid" }) : Effect.fail("bad"),
					),
					{ attempts: 1, final: true },
				);
			}),
		{
			...options,
			version,
			input: Schema.Struct({ who: Schema.optional(Schema.String) }),
		},
	);

describe("migrate", () => {
	it("a step a transform gives another name is carried: it is not left out and does not run again", async () => {
		const { store } = clocked();
		let priced = 0;
		const body = <const N>(
			name: Fixed<N>,
			version: string,
			more: object = {},
		) =>
			flow(
				"Mig.a",
				(_, { waitFor }) =>
					Effect.gen(function* () {
						yield* step(
							name,
							Effect.gen(function* () {
								priced += 1;
								yield* stage({
									entityId: "order-1",
									facts: [{ type: "priced" }],
								});
								return { result: 10 };
							}),
						);
						return yield* waitFor("m");
					}),
				{
					version,
					input: Schema.Struct({ who: Schema.optional(Schema.String) }),
					waits,
					...more,
				},
			);
		const renamed = migration<{ who?: string }>({
			transform: (old) => ({
				input: {},
				open: old.open,
				passed: old.passed.map((each) => ({
					...each,
					payload: { ...each.payload, step: "cost" },
				})),
			}),
		});
		await run(
			Effect.gen(function* () {
				yield* pass(store, body("price", "1"), ID);
				const v2 = body("cost", "2", { migrations: { "1": renamed } });
				expect(yield* migrate(store, v2, ID, { apply: true })).toMatchObject({
					leftOut: [],
					unreached: [],
				});
				expect(yield* pass(store, v2, NEXT)).toBe("waiting m");
			}),
		);
		expect(priced).toBe(1);
	});

	it("says what applying it does and writes nothing, then brings a failed instance back from before a step", async () => {
		const { store } = clocked();
		let fixed = false;
		const v1 = charged("1", () => fixed);
		const v2 = charged("2", () => fixed, { migrations: same });
		await run(
			Effect.gen(function* () {
				expect(yield* pass(store, v1, ID)).toBe("FlowFailed");
				const old = yield* store.load(ID);
				fixed = true;
				const report = {
					id: ID,
					next: NEXT,
					from: "1",
					to: "2",
					state: "failed",
					live: "step price",
					unreached: [],
					leftOut: [{ step: "price", entities: ["order-1"] }],
					applied: false,
				};
				const cut = { before: "price" };
				expect(yield* migrate(store, v2, ID, cut)).toEqual(report);
				expect(yield* store.load(ID)).toEqual(old);
				expect(yield* store.load(NEXT)).toEqual([]);
				const by = userParty("ada");
				expect(
					yield* migrate(store, v2, ID, { ...cut, apply: true, by }),
				).toEqual({ ...report, applied: true });
				const now = yield* store.load(ID);
				expect(now.slice(0, -1)).toEqual(old);
				expect(now.at(-1)).toMatchObject({
					kind: "flow_closed",
					payload: {
						to: NEXT,
						by,
						reason: 'migrated from version "1" to "2"',
					},
				});
				expect((yield* store.rows([ID]))[0]?.state).toBe("closed");
				expect(yield* pass(store, v2, NEXT)).toBe("paid");
				for (const [of, id] of [
					[v1, ID],
					[v2, NEXT],
				] as const) {
					expect(yield* replay(of, { store, id })).toEqual({
						id,
						divergence: undefined,
					});
				}
				expect((yield* family(store, ID)).map((member) => member.id)).toEqual([
					ID,
					NEXT,
				]);
			}),
		);
	});

	it("reads the input it would cross with by the flow's schema, carried or transformed, dry and applied alike", async () => {
		const { store } = clocked();
		const Old = Schema.Struct({ who: Schema.String });
		const Input = Schema.Struct({
			who: Schema.String,
			country: Schema.Literals(["GB", "IE"]),
		});
		const old = flow("Mig.a", (_, { waitFor }) => waitFor("m"), {
			version: "1",
			input: Old,
			waits,
		});
		const crossing = (from: Migration<typeof Input.Type>, apply = false) => {
			let ran = 0;
			const next = flow(
				"Mig.a",
				(input, { waitFor }) => {
					ran += 1;
					return Effect.andThen(waitFor("m"), Effect.succeed(input.country));
				},
				{ version: "2", input: Input, waits, migrations: { "1": from } },
			);
			return Effect.map(migrate(store, next, ID, { apply }), (said) => ({
				...said,
				ran,
			}));
		};
		const to = (country: unknown) =>
			migration({
				transform: (taken) => ({
					...taken,
					input: { ...(taken.input as object), country } as typeof Input.Type,
				}),
			});
		await run(
			Effect.gen(function* () {
				yield* pass(store, old, ID);
				for (const [from, issue] of [
					[migration(), "country: Missing key"],
					[to("FR"), 'country: Expected "GB" | "IE"'],
				] as const) {
					for (const apply of [false, true]) {
						const said = yield* crossing(from, apply);
						expect(said).not.toHaveProperty("live");
						expect(said).toMatchObject({
							problem: {
								reason: `the input it would start with is not one version "2" of Mig.a takes: ${issue}`,
								next: 'supply it in the transform of migrations["1"]',
							},
							applied: false,
							ran: 0,
						});
					}
				}
				expect(yield* store.load(NEXT)).toEqual([]);
				const fits = yield* crossing(to("IE"), true);
				expect(fits).not.toHaveProperty("problem");
				expect(fits.applied).toBe(true);
			}),
		);
	});

	it("leaves out the failure that ended it where an engine before advised otherwise", async () => {
		const { store } = clocked();
		await run(
			Effect.gen(function* () {
				const v1 = charged("1", () => false);
				yield* pass(store, v1, ID);
				const facts = (yield* store.load(ID)).map((fact) =>
					fact.kind === "flow_failed"
						? {
								...fact,
								payload: {
									...fact.payload,
									error: String(fact.payload.error).replace(
										/; next: .*$/,
										"; next: start again",
									),
								},
							}
						: fact,
				);
				expect(names(snapshotOf(facts).passed)).toEqual(["open", "price"]);
				const older = memoryStore({ facts });
				expect(yield* replay(v1, { store: older, id: ID })).toEqual({
					id: ID,
					divergence: undefined,
				});
			}),
		);
	});

	it("leaves out the failure whose words ended it and keeps the one the body caught", async () => {
		const { store } = clocked();
		await run(
			Effect.gen(function* () {
				yield* pass(
					store,
					charged("1", () => false),
					ID,
				);
				const facts = yield* store.load(ID);
				expect(names(snapshotOf(facts).passed)).toEqual(["open", "price"]);
				expect(names(snapshotOf(facts, { to: 4 }).passed)).toEqual(["open"]);
			}),
		);
	});

	it("carries a caught failure of a step given no attempts, whose step is asked again where the journal lacks it", async () => {
		const made = <const N>(version: string, last: Fixed<N>) =>
			flow(
				"Mig.a",
				() =>
					Effect.gen(function* () {
						const found = yield* step("find", Effect.fail("none")).pipe(
							Effect.catch((error) => Effect.succeed(error)),
						);
						yield* step("after", Effect.succeed({ result: found }), {
							key: String(found),
						});
						yield* wait("t", "1 hour");
						return yield* says(last);
					}),
				{
					version,
					input: Schema.Struct({ who: Schema.String }),
					migrations: version === "1" ? undefined : same,
				},
			);
		const { store } = clocked();
		await run(
			Effect.gen(function* () {
				yield* pass(store, made("1", "z"), ID);
				expect(yield* migrate(store, made("2", "y"), ID)).toMatchObject({
					live: "wait t",
				});
				const facts = yield* store.load(ID);
				const older = memoryStore();
				yield* older.append([
					{
						entityId: ID,
						facts: facts
							.filter(({ kind }) => kind !== "step_failed")
							.map(({ payload }) => payload as unknown as NewFact),
					},
				]);
				expect(yield* migrate(older, made("2", "y"), ID)).toMatchObject({
					live: "step find",
				});
			}),
		);
	});

	it("ends where it is cut, among the answers a segment carries too, whose open wait is then asked afresh, and refuses a name the journal does not hold", async () => {
		const { store } = clocked();
		const of = flow(
			"Mig.a",
			(_, { waitFor }) =>
				Effect.gen(function* () {
					yield* says("a");
					yield* says("b");
					yield* waitFor("m", { within: "10 minutes" });
				}),
			{ version: "1", input: Schema.Struct({ who: Schema.String }), waits },
		);
		const read = (facts: ReadonlyArray<Fact>, cut: Cut) => {
			const { passed, open } = snapshotOf(facts, cut);
			return [names(passed), names(open)];
		};
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				yield* migrate(store, of, ID, { apply: true });
				const carried = yield* store.load(NEXT);
				expect(read(carried, { before: "b" })).toEqual([["a"], []]);
				expect(read(carried, { before: "m" })).toEqual([["a", "b"], []]);
				expect(read(carried, { to: 0 })).toEqual([["a", "b"], ["m"]]);
				yield* pass(store, of, NEXT);
				const own = yield* store.load(NEXT);
				expect(read(own, { before: "m" })).toEqual([["a", "b"], []]);
				expect(read(own, { to: 1 })).toEqual([["a", "b"], ["m"]]);
				const none =
					'it holds no step, wait or guard named "c": it has not reached it';
				expect(() => read(own, { before: "c" })).toThrow(none);
				expect(
					yield* why(migrate(store, of, NEXT, { before: "c", apply: true })),
				).toContain(`not migrated: ${none}`);
				expect(yield* store.load(`${ID}#3`)).toEqual([]);
			}),
		);
	});

	it("keeps a caught refusal of the words the flow ended with, cut before the one that ended it", async () => {
		const { store } = clocked();
		const asks = guard("g", Effect.succeed(pause("look")));
		const of = flow(
			"Mig.a",
			() =>
				Effect.andThen(
					Effect.catchTag(asks, "GuardRefused", () => Effect.void),
					asks,
				),
			{ version: "1", input: Schema.Struct({ who: Schema.String }), waits },
		);
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				for (const ends of ["waiting g", "FlowFailed"]) {
					yield* send(store, of, "g", { pass: false, reason: "no" });
					expect(yield* pass(store, of, ID)).toBe(ends);
				}
				const facts = yield* store.load(ID);
				expect(names(snapshotOf(facts).passed)).toEqual(["g", "g", "g", "g#2"]);
				expect(names(snapshotOf(facts, { before: "g#2" }).passed)).toEqual([
					"g",
					"g",
					"g",
				]);
			}),
		);
	});

	it("leaves out a failure carried from an earlier segment when its words ended this one", async () => {
		const { store } = clocked();
		let late = false;
		const of = flow(
			"Mig.a",
			() =>
				Effect.gen(function* () {
					const failure = yield* Effect.flip(
						step("a", Effect.fail("bad"), { attempts: 1, final: true }),
					);
					yield* late ? says("b") : wait("t", "1 hour");
					return yield* Effect.fail(failure);
				}),
			{ version: "1", input: Schema.Struct({ who: Schema.String }) },
		);
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				yield* migrate(store, of, ID, { apply: true });
				late = true;
				expect(yield* pass(store, of, NEXT)).toBe("FlowFailed");
				const { passed } = snapshotOf(yield* store.load(NEXT));
				expect(names(passed)).toEqual(["b"]);
			}),
		);
	});

	it("asks a refused guard for a new verdict", async () => {
		const { store } = clocked();
		const of = flow("Mig.a", () => guard("g", Effect.succeed(pause("look"))), {
			version: "1",
			input: Schema.Struct({ who: Schema.String }),
			waits,
		});
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				yield* send(store, of, "g", { pass: false, reason: "no" });
				expect(yield* pass(store, of, ID)).toBe("FlowFailed");
				yield* migrate(store, of, ID, { apply: true });
				expect(yield* pass(store, of, NEXT)).toBe("waiting g");
				yield* send(store, of, "g", { pass: true }, NEXT);
				expect(yield* pass(store, of, NEXT)).toBeUndefined();
			}),
		);
	});

	it("keeps an open wait's deadline, asks a left-out wait afresh and never a signal it took", async () => {
		const { clock, store } = clocked();
		const make = (version: string, more: object = {}) =>
			flow(
				"Mig.a",
				(_, { waitFor }) =>
					Effect.gen(function* () {
						yield* waitFor("m", { within: "10 minutes" });
						return yield* waitFor("m", { within: "10 minutes" });
					}),
				{
					version,
					input: Schema.Struct({ who: Schema.String }),
					waits,
					...more,
				},
			);
		const v1 = make("1");
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				yield* send(store, v1, "m", "one");
				yield* pass(store, v1, ID);
				clock.at += MINUTE;
				const kept = snapshotOf(yield* store.load(ID));
				expect(kept.open[0]?.payload.until).toBe(1_000_000 + 10 * MINUTE);
				const dropped = migration({
					snapshot: (old) => ({ ...old.snapshot(), passed: [] }),
				});
				yield* migrate(store, make("2", { migrations: { "1": dropped } }), ID, {
					apply: true,
				});
				const { bounds, snapshot } = opened(yield* store.load(NEXT));
				expect(snapshot.open).toEqual([]);
				expect(bounds).toEqual([["m", 1]]);
				expect(yield* pass(store, make("2"), NEXT)).toBe("waiting m");
				expect((yield* store.load(NEXT))[1]?.payload.until).toBe(
					clock.at + 10 * MINUTE,
				);
			}),
		);
	});

	it("raises the bounds by an end the transform carries", async () => {
		const { store } = clocked();
		const make = (version: string, more: object = {}) =>
			flow("Mig.a", (_, { waitFor }) => waitFor("m"), {
				version,
				input: Schema.Struct({ who: Schema.String }),
				waits,
				...more,
			});
		const given = migration({
			transform: (taken) => ({
				...taken,
				passed: [
					{
						kind: "wait_ended" as const,
						at: 1,
						payload: { type: "wait_ended", name: "m", signal: 7 },
					},
				],
			}),
		});
		await run(
			Effect.gen(function* () {
				yield* pass(store, make("1"), ID);
				const v2 = make("2", { migrations: { "1": given } });
				yield* migrate(store, v2, ID, { apply: true });
				expect(opened(yield* store.load(NEXT)).bounds).toEqual([["m", 7]]);
			}),
		);
	});

	it("asks a withdrawn request again, carries an open one and withdraws one it leaves out", async () => {
		const { store } = clocked();
		let broken = true;
		const of = flow(
			"Mig.a",
			(_, { waitFor }) =>
				Effect.gen(function* () {
					yield* step(
						"ask",
						openRequest({
							call: { name: "amend", input: {} },
							for: userParty("ada"),
							may: [userParty("bob")],
							why: "x",
						} as never),
					);
					if (broken) {
						yield* step("boom", Effect.fail("no"), {
							attempts: 1,
							final: true,
						});
					}
					return yield* waitFor(REQUEST_WAIT);
				}),
			{ version: "1", input: Schema.Struct({ who: Schema.String }), waits },
		);
		const kinds = (id: string) =>
			Effect.map(store.load(id), (facts) => facts.map(({ kind }) => kind));
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				broken = false;
				expect((yield* migrate(store, of, ID, { apply: true })).live).toBe(
					"step ask",
				);
				yield* pass(store, of, NEXT);
				const second = yield* migrate(store, of, NEXT, { apply: true });
				const [request = ""] =
					opened(yield* store.load(second.next)).requests ?? [];
				expect(request).toContain(NEXT);
				expect(yield* kinds(request)).toEqual(["request_opened"]);
				const third = yield* migrate(store, of, second.next, {
					before: "ask",
					apply: true,
				});
				expect(yield* kinds(request)).toEqual([
					"request_opened",
					"request_withdrawn",
				]);
				expect(opened(yield* store.load(third.next)).requests).toBeUndefined();
			}),
		);
	});

	it("names the answers the new body did not reach, and does not apply where it cannot run", async () => {
		const { store } = clocked();
		const v1 = flow(
			"Mig.a",
			() => Effect.andThen(says("a", { n: 1 }), wait("t", "1 hour")),
			{ version: "1", input: Schema.Struct({ who: Schema.String }) },
		);
		const renamed = flow("Mig.a", () => says("alpha"), {
			version: "2",
			input: Schema.Struct({ who: Schema.String }),
			migrations: same,
		});
		const fails = flow(
			"Mig.a",
			() =>
				Effect.map(says("a"), (answer) => {
					throw new Error(`no total in ${JSON.stringify(answer)}`);
				}),
			{
				version: "2",
				input: Schema.Struct({ who: Schema.String }),
				migrations: same,
			},
		);
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				expect(yield* migrate(store, renamed, ID)).toMatchObject({
					live: "step alpha",
					unreached: ["step a"],
				});
				const told = yield* migrate(store, fails, ID, { apply: true });
				expect(told.problem?.reason).toContain('no total in {"n":1}');
				expect(told.applied).toBe(false);
				expect(yield* store.load(NEXT)).toEqual([]);
			}),
		);
	});

	it("does not apply where the new body fails on a failure it is given", async () => {
		const { store } = clocked();
		const shut = step("open", Effect.fail("shut"), { attempts: 1 });
		const after = wait("t", "1 hour");
		const v1 = flow(
			"Mig.a",
			() =>
				Effect.andThen(
					Effect.catch(shut, () => Effect.void),
					after,
				),
			{ version: "1", input: Schema.Struct({ who: Schema.String }) },
		);
		const v2 = flow("Mig.a", () => Effect.andThen(shut, after), {
			version: "2",
			input: Schema.Struct({ who: Schema.String }),
			migrations: same,
		});
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				const told = yield* migrate(store, v2, ID, { apply: true });
				expect(told.problem?.reason).toContain(
					'step "open" failed after 1 attempt',
				);
				expect(told.applied).toBe(false);
			}),
		);
	});

	it("writes nothing where the journal moved, or a left-out request was answered, since it was read", async () => {
		const { store } = clocked();
		const of = flow(
			"Mig.a",
			() =>
				Effect.andThen(
					step(
						"ask",
						openRequest({
							call: { name: "amend", input: {} },
							for: userParty("ada"),
							may: [userParty("bob")],
							why: "x",
						} as never),
					),
					wait("t", "1 hour"),
				),
			{ version: "1", input: Schema.Struct({ who: Schema.String }), waits },
		);
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				const old = yield* store.load(ID);
				const [request = ""] = requestIdsOf(old);
				for (const [entityId, fact] of [
					[
						request,
						{ type: "request_granted", by: userParty("bob"), role: null },
					],
					[ID, { type: "wait_ended", name: "t" }],
				] as const) {
					const { length: after } = yield* store.load(entityId);
					const lands = store.append([{ entityId, facts: [fact], after }]);
					const raced: Store =
						entityId === ID
							? {
									...store,
									clock: Effect.andThen(Effect.orDie(lands), store.clock),
								}
							: {
									...store,
									append: (writes) =>
										Effect.andThen(lands, store.append(writes)),
								};
					expect(
						yield* Effect.flip(
							migrate(raced, of, ID, { before: "ask", apply: true }),
						),
					).toMatchObject({ _tag: "StaleWrite", entityId });
					expect(yield* store.load(NEXT)).toEqual([]);
				}
				expect((yield* store.load(ID)).length).toBe(old.length + 1);
			}),
		);
	});

	it("stops a run in progress that took no lock, the step it was in run again", async () => {
		const { store } = clocked();
		await run(
			Effect.gen(function* () {
				const begun = yield* Deferred.make<void>();
				const gate = yield* Deferred.make<void>();
				let runs = 0;
				const of = flow(
					"Mig.a",
					() =>
						step(
							"slow",
							Effect.gen(function* () {
								runs += 1;
								yield* Deferred.succeed(begun, undefined);
								yield* Deferred.await(gate);
								return { result: runs };
							}),
						),
					{ version: "1", input: Schema.Struct({ who: Schema.String }) },
				);
				const running = yield* Effect.forkChild(pass(store, of, ID));
				yield* Deferred.await(begun);
				yield* migrate(store, of, ID, { apply: true });
				const old = yield* store.load(ID);
				yield* Deferred.succeed(gate, undefined);
				expect(yield* Fiber.join(running)).toBe("StaleWrite");
				expect(yield* store.load(ID)).toEqual(old);
				expect(yield* pass(store, of, NEXT)).toBe(2);
			}),
		);
	});

	it("refuses an ended, an unlisted, one asked again by its earlier segment's id and a handed-on one, and an entry that throws", async () => {
		const { store } = clocked();
		const v1 = flow("Mig.a", () => wait("t", "1 hour"), {
			version: "1",
			input: Schema.Struct({ who: Schema.String }),
		});
		const held = (id: string) =>
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "step_failed", step: "s", attempts: 1, error: "no" },
						{ type: "flow_held", reason: "step", step: "s", inbox: 0 },
					],
					after: 2,
				},
			]);
		const v2 = (migrations: object) =>
			flow("Mig.a", () => wait("t", "1 hour"), {
				version: "2",
				input: Schema.Struct({ who: Schema.String }),
				migrations: migrations as never,
			});
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				expect(yield* why(migrate(store, v2({}), ID))).toContain(
					'states no migration from version "1" to "2"',
				);
				const thrown = migration({
					transform: () => {
						throw new Error("no who");
					},
				});
				expect(yield* why(migrate(store, v2({ "1": thrown }), ID))).toContain(
					'migrations["1"] threw migrating Mig.a:1: Error: no who',
				);
				yield* migrate(store, v1, ID, { apply: true });
				expect(yield* why(migrate(store, v1, ID))).toContain(
					`${NEXT} is not migrated: ${ID} goes on as it, at version "1" already`,
				);
				expect(yield* why(migrate(store, v1, ID, { to: 1 }))).toContain(
					`${ID} closed, so the seq 1 given is of no fact of this one`,
				);
				yield* pass(store, v1, "Mig.a:2");
				yield* held("Mig.a:2");
				yield* endFlow(store, "Mig.a:2", { reason: "done with" });
				expect(yield* why(migrate(store, v1, "Mig.a:2"))).toContain(
					"it was ended for good, ended: done with",
				);
				const left = snapshotOf(yield* store.load("Mig.a:2"));
				expect([names(left.passed), names(left.open)]).toEqual([[], ["t"]]);
				yield* pass(store, v1, "Mig.a:3");
				yield* store.append([
					{
						entityId: threadOf("Mig.a:3"),
						facts: [{ type: "thread_held", flow: "Mig.b:1" }],
					},
				]);
				expect(
					yield* Effect.flip(migrate(store, v1, "Mig.a:3", { apply: true })),
				).toMatchObject({ _tag: "ThreadPassed", holder: "Mig.b:1" });
				expect(yield* store.load("Mig.a:3#2")).toEqual([]);
			}),
		);
	});

	it("begins an ended one again only as a standing flow's own, by somebody named, and once", async () => {
		const { store } = clocked();
		const v1 = flow("Mig.a", () => wait("t", "1 hour"), {
			version: "1",
			input: Schema.Struct({ who: Schema.String }),
		});
		const own = "Mig.a:standing";
		const by = "user:ops" as const;
		await run(
			Effect.gen(function* () {
				for (const id of [own, "Mig.a:2"]) {
					yield* pass(store, v1, id);
					yield* endFlow(store, id, { reason: "wrong id" });
				}
				const over = "is not migrated: it was ended for good, ended: wrong id";
				for (const apply of [false, true]) {
					expect(
						yield* why(
							migrate(store, v1, "Mig.a:2", { standing: true, by, apply }),
						),
					).toBe(`Mig.a:2 ${over}`);
					expect(yield* why(migrate(store, v1, own, { by, apply }))).toBe(
						`${own} ${over}`,
					);
					expect(
						yield* why(migrate(store, v1, own, { standing: true, apply })),
					).toBe(
						`${own} ${over}; next: say who begins this standing flow again, --by user:<id> (by in code)`,
					);
				}
				const again = { standing: true, apply: true, by };
				expect(yield* migrate(store, v1, own, again)).toMatchObject({
					next: `${own}#2`,
					state: "ended",
					live: "wait t",
					applied: true,
				});
				expect((yield* store.load(own)).at(-1)).toMatchObject({
					kind: "flow_closed",
					payload: { to: `${own}#2`, by },
				});
				expect(yield* why(migrate(store, v1, own, again))).toContain(
					"goes on as it, at version",
				);
				yield* endFlow(store, own, { reason: "after all" });
				expect((yield* store.instance(`${own}#2`))?.state).toBe("ended");
			}),
		);
	});

	it("resets a failed or held one by its first id each time, from a step too, and not while what it opened runs", async () => {
		const { store } = clocked();
		let broken = true;
		const of = flow(
			"Mig.a",
			() =>
				Effect.gen(function* () {
					yield* step("pack", Effect.succeed({ result: null }));
					yield* step(
						"charge",
						Effect.suspend(() =>
							broken ? Effect.fail("no") : Effect.succeed({ result: null }),
						),
						{ attempts: 1, final: true },
					);
					yield* wait("t", "1 hour");
				}),
			{ version: "1", input: Schema.Struct({ who: Schema.String }) },
		);
		const again = (cut = {}) => migrate(store, of, ID, { ...cut, apply: true });
		const refused = (segment: string) =>
			`${segment} is not migrated: ${ID} goes on as it, at version "1" already, neither failed nor held`;
		await run(
			Effect.gen(function* () {
				yield* pass(store, of, ID);
				expect((yield* again()).next).toBe(NEXT);
				expect(yield* why(again())).toContain(refused(NEXT));
				yield* pass(store, of, NEXT);
				expect(yield* again({ before: "charge" })).toMatchObject({
					id: NEXT,
					next: `${ID}#3`,
					live: "step charge",
				});
				broken = false;
				yield* pass(store, of, `${ID}#3`);
				for (const cut of [{}, { before: "charge" }]) {
					expect(yield* why(again(cut))).toContain(refused(`${ID}#3`));
				}
				expect(
					yield* migrate(store, of, `${ID}#3`, { before: "charge" }),
				).toMatchObject({ id: `${ID}#3`, live: "step charge" });
				yield* store.append([
					{
						entityId: `${ID}#3`,
						facts: [{ type: "flow_held", reason: "failures", inbox: 0 }],
						after: (yield* store.load(`${ID}#3`)).length,
					},
				]);
				expect((yield* again()).next).toBe(`${ID}#4`);
			}),
		);
	});

	it("names the parent already told of a failure", async () => {
		const { store } = clocked();
		const child = charged("1", () => false);
		const parent = flow(
			"Mig.p",
			() => step("start", Effect.as(started(child, ID, {}), { result: null })),
			{ version: "1", input: Schema.Struct({ who: Schema.String }) },
		);
		await run(
			Effect.gen(function* () {
				yield* pass(store, parent, "Mig.p:1");
				yield* pass(store, child, ID);
				expect((yield* migrate(store, child, ID)).told).toBe("Mig.p:1");
			}),
		);
	});

	it("refuses a registry of anything but migrations, and one naming its own version", () => {
		const of = (migrations: unknown) => () =>
			flow("Mig.a", () => Effect.void, {
				version: "1",
				input: Schema.Null,
				migrations: migrations as never,
			});
		expect(of({ "0": () => ({}) })).toThrow("must be an object of migrations");
		expect(of(same)).toThrow('names its own version "1"');
	});
});
