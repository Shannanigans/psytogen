import {
	flow,
	flowOn,
	memoryStore,
	migrate,
	migration,
	replay,
	runFlow,
	type Store,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { admittedRole, memoryUsers } from "../../../../test/users.ts";
import { ROLES } from "../../../providers/procedures/roles.ts";
import { testDeps } from "../deps.ts";
import { entityId } from "../facts.ts";
import { mayCreate } from "../rule.ts";
import { sampleFacts } from "../samples.ts";
import { definition, NAME } from "./{{flow}}.ts";

const MODULE = "{{Module}}";
const ENTITY = `${MODULE}-1`;
const STORED = entityId(ENTITY);
const CREATED = sampleFacts(ENTITY);
const KINDS = CREATED.map((fact) => fact.type);
const FLOW_ID = flowOn(NAME, ENTITY);
const STARTER = "ada";
const ROLE = admittedRole((role) =>
	mayCreate({ source: "step", user: { id: STARTER, role }, flow: FLOW_ID }),
);
const asStarter = (role: string | null = ROLE) =>
	memoryUsers({ [STARTER]: role });

const subject = definition(testDeps());

const run = (store: Store, role: string | null = ROLE) =>
	Effect.runPromise(
		runFlow(subject, {
			store,
			id: FLOW_ID,
			input: { id: ENTITY },
			worker: "test",
			by: userParty(STARTER),
		}).pipe(asStarter(role)),
	);

const kinds = async (store: Store, id: string) =>
	(await Effect.runPromise(store.load(id))).map((fact) => fact.kind);

describe(NAME, () => {
	test("records the entity's fact once, waits, and completes", async () => {
		const store = memoryStore();
		expect(await run(store)).toEqual({ id: ENTITY, recorded: CREATED.length });
		expect(await kinds(store, STORED)).toEqual(KINDS);
		expect(await kinds(store, FLOW_ID)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"flow_completed",
		]);
	});

	test("a run for a person records them on the entity's first fact, as the samples' create for them", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			runFlow(subject, {
				store,
				id: FLOW_ID,
				input: { id: ENTITY },
				worker: "test",
				by: userParty(STARTER),
			}).pipe(asStarter()),
		);
		const [first] = await Effect.runPromise(store.load(STORED));
		expect(first?.payload).toEqual(sampleFacts(ENTITY, STARTER)[0]);
	});

	test("a second run answers from the journal and writes nothing", async () => {
		const store = memoryStore();
		await run(store);
		expect(await run(store)).toEqual({ id: ENTITY, recorded: CREATED.length });
		expect(await kinds(store, STORED)).toEqual(KINDS);
		expect(await kinds(store, FLOW_ID)).toHaveLength(6);
	});

	test("a flow on an entity that already holds its first fact records nothing more and goes on to its wait", async () => {
		const store = memoryStore();
		await run(store);
		const second = `second:${ENTITY}`;
		expect(
			await Effect.runPromise(
				runFlow(subject, {
					store,
					id: second,
					input: { id: ENTITY },
					worker: "test",
					by: userParty(STARTER),
				}).pipe(asStarter()),
			),
		).toEqual({ id: ENTITY, recorded: 0 });
		expect(await kinds(store, STORED)).toEqual(KINDS);
		expect(await kinds(store, second)).toHaveLength(6);
		expect(await kinds(store, second)).toEqual(await kinds(store, FLOW_ID));
	});

	test("a run waiting under version 1, migrated to a version 2 that states how: its next segment does not run the first step again, and the flow completes", async () => {
		const store = memoryStore();
		const waiting = await Effect.runPromise(
			Effect.flip(
				runFlow(definition(testDeps({ pause: "200 millis" })), {
					store,
					id: FLOW_ID,
					input: { id: ENTITY },
					worker: "test",
					by: userParty(STARTER),
					interval: "1 millis",
				}).pipe(asStarter()),
			),
		);
		expect(waiting).toMatchObject({ _tag: "Waiting", name: "pause" });
		const later = flow(NAME, subject.body, {
			version: "2",
			input: subject.input,
			waits: subject.waits,
			migrations: { "1": migration() },
		});
		const { next } = await Effect.runPromise(
			migrate(store, later, FLOW_ID, { apply: true }),
		);
		const result = await Effect.runPromise(
			runFlow(later, {
				store,
				id: next,
				input: { id: ENTITY },
				worker: "test",
			}).pipe(asStarter()),
		);
		expect(result).toEqual({ id: ENTITY, recorded: CREATED.length });
		expect(await kinds(store, STORED)).toEqual(KINDS);
		expect(await kinds(store, next)).not.toContain("step_started");
	});

	test("a run with no starter does as mayCreate says of a caller signed in as nobody: records the entity's fact where it admits one, ends on its refusal where it does not", async () => {
		const store = memoryStore();
		const admitted = mayCreate({ source: "step", user: undefined });
		const ran = await Effect.runPromise(
			Effect.result(
				runFlow(subject, {
					store,
					id: FLOW_ID,
					input: { id: ENTITY },
					worker: "test",
				}),
			),
		);
		expect(ran).toMatchObject(
			admitted
				? { _tag: "Success", success: { id: ENTITY, recorded: CREATED.length } }
				: { _tag: "Failure" },
		);
		expect(await kinds(store, STORED)).toEqual(admitted ? KINDS : []);
		expect((await kinds(store, FLOW_ID)).at(-1)).toBe(
			admitted ? "flow_completed" : "flow_failed",
		);
	});

	test("a run for a starter holding each of the project's roles, or none, does as mayCreate says of them with the role the user table holds when the step runs: records the entity's fact where it admits them, nothing where it does not", async () => {
		for (const role of [null, ...ROLES]) {
			const store = memoryStore();
			await run(store, role).catch(() => undefined);
			const admitted = mayCreate({
				source: "step",
				user: { id: STARTER, role },
				flow: FLOW_ID,
			});
			expect(await kinds(store, STORED), `${role}`).toEqual(
				admitted ? KINDS : [],
			);
		}
	});

	test("its journal replays with no divergence", async () => {
		const store = memoryStore();
		await run(store);
		const replayed = await Effect.runPromise(
			replay(subject, { store, id: FLOW_ID }),
		);
		expect(replayed.divergence).toBeUndefined();
	});
});
