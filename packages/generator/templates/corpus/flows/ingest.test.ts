import {
	type Calling,
	flow,
	memoryStore,
	migrate,
	migration,
	replay,
	runFlow,
	runService,
	type Store,
	scriptedEmbedder,
	startFlow,
} from "@psytogen/flow";
import { decode } from "@psytogen/runtime";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { useFlows } from "../../../providers/offers/offers.ts";
import { testDeps } from "../deps.ts";
import { entityId } from "../facts.ts";
import { DIMS } from "../../../providers/models/gateways/embed.ts";
import { scriptedCorpus } from "../../../../test/{{Module}}.scripted.ts";
import { add } from "../services/add.ts";
import { replace } from "../services/replace.ts";
import { definition, NAME } from "./ingest.ts";

const MODULE = "{{Module}}";
const ENTITY = `${MODULE}-1`;
const STORED = entityId(ENTITY);
const FLOW_ID = `${NAME}:${ENTITY}`;
const WRITER: Calling = {
	source: "command",
	user: { id: "writer", role: ADMIN },
};
const DOCUMENT = {
	id: ENTITY,
	title: "Returns",
	text: "a refund is issued within fourteen days of the return",
};

const added = (store: Store, document = DOCUMENT) =>
	Effect.runPromise(runService(add, document, WRITER, store));

const run = (
	store: Store,
	subject: ReturnType<typeof definition>,
	id = FLOW_ID,
	embedder = scriptedEmbedder(DIMS),
) =>
	Effect.runPromise(
		Effect.result(
			runFlow(subject, {
				store,
				id,
				input: { id: ENTITY },
				worker: "test",
			}).pipe(scriptedCorpus([], embedder)),
		),
	);

const load = async (store: Store, id: string) =>
	Effect.runPromise(store.load(id));

const steps = async (store: Store, id = FLOW_ID) =>
	(await load(store, id)).filter((f) => f.kind === "step_completed");

beforeEach(() => useFlows([definition(testDeps())]));

afterEach(() => useFlows(undefined));

describe(NAME, () => {
	test("begun by add, which records the document's first fact: records the three stages after it once, each named and reading the document", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		await added(store);
		expect((await load(store, FLOW_ID))[0]?.payload).toMatchObject({
			type: "flow_started",
			flow: NAME,
			input: { id: ENTITY },
			by: "user:writer",
		});
		const done = await run(store, definition(testDeps()), FLOW_ID, embedder);
		expect(done._tag).toBe("Success");
		expect((await load(store, STORED)).map((f) => f.kind)).toEqual([
			`${MODULE}Received`,
			`${MODULE}Split`,
			`${MODULE}Embedded`,
			`${MODULE}Indexed`,
		]);
		const completed = await steps(store);
		expect(completed.map((f) => f.payload.step)).toEqual([
			"split",
			"embed",
			"index",
		]);
		for (const each of completed) expect(each.payload.reads).toEqual([STORED]);
		expect(completed[1]?.payload.cost).toEqual({
			model: "scripted",
			reason: "the document's chunks",
			answered: "scripted",
			at: expect.any(String),
			input: 0,
			output: 0,
		});
		expect(embedder.calls).toHaveLength(1);
		const embedded = (await load(store, STORED))[2]?.payload as unknown as {
			dims: number;
			encoding: string;
			chunks: { vector: string }[];
		};
		expect(embedded.dims).toBe(DIMS);
		expect(embedded.encoding).toBe("f16");
		expect(decode(embedded.chunks[0]?.vector ?? "")).toHaveLength(DIMS);
	});

	test("an ingestion begun another way, with no document added, ends at its first stage and adds nothing", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			startFlow(store, {
				flow: definition(testDeps()),
				id: FLOW_ID,
				input: { id: ENTITY },
				by: "user:writer",
			}),
		);
		const done = await run(store, definition(testDeps()));
		expect(done._tag).toBe("Failure");
		expect(JSON.stringify(done)).toContain(
			`${ENTITY} is at its receive stage, not split`,
		);
		expect(await load(store, STORED)).toEqual([]);
	});

	test("a failed embedding call is tried again and then held, never ended: one transient error is recovered in the run, a lasting one leaves the document at embed and the flow not ended", async () => {
		const failing = async (failures: number) => {
			const store = memoryStore();
			await added(store);
			const good = scriptedEmbedder(DIMS);
			let calls = 0;
			const flaky = {
				...good,
				embed: (request: Parameters<typeof good.embed>[0]) => {
					calls += 1;
					return calls <= failures
						? Effect.fail(new Error("503 Service Unavailable"))
						: good.embed(request);
				},
			} as unknown as typeof good;
			const ran = await run(store, definition(testDeps()), FLOW_ID, flaky);
			return {
				ran,
				calls,
				flow: (await load(store, FLOW_ID)).map((f) => f.kind),
				document: (await load(store, STORED)).map((f) => f.kind),
			};
		};
		const transient = await failing(1);
		expect(transient.ran).toMatchObject({ _tag: "Success" });
		expect(transient.calls).toBe(2);
		expect(transient.document).toContain(`${MODULE}Indexed`);
		const lasting = await failing(3);
		expect(lasting.ran).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "StepFailed", step: "embed", attempts: 3 },
		});
		expect(lasting.flow).not.toContain("flow_failed");
		expect(lasting.document).toEqual([`${MODULE}Received`, `${MODULE}Split`]);
	});

	test("a document with no chunk: four facts, indexed with none, no embedder call and no cost", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		await added(store, { ...DOCUMENT, text: "" });
		const done = await run(store, definition(testDeps()), FLOW_ID, embedder);
		expect(done._tag).toBe("Success");
		const facts = await load(store, STORED);
		expect(facts.map((f) => f.kind)).toHaveLength(4);
		expect(facts[3]?.payload).toEqual({
			type: `${MODULE}Indexed`,
			chunks: 0,
		});
		expect(embedder.calls).toHaveLength(0);
		const completed = await steps(store);
		expect(completed.map((f) => Object.hasOwn(f.payload, "cost"))).toEqual([
			false,
			false,
			false,
		]);
	});

	test("a second run answers from the journal: nothing written, no embedder call", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		const subject = definition(testDeps());
		await added(store);
		await run(store, subject, FLOW_ID, embedder);
		const before = (await load(store, FLOW_ID)).length;
		await run(store, subject, FLOW_ID, embedder);
		expect((await load(store, FLOW_ID)).length).toBe(before);
		expect(embedder.calls).toHaveLength(1);
	});

	test("its journal replays with no divergence", async () => {
		const store = memoryStore();
		const subject = definition(testDeps());
		await added(store);
		await run(store, subject);
		const replayed = await Effect.runPromise(
			replay(subject, { store, id: FLOW_ID }),
		);
		expect(replayed.divergence).toBeUndefined();
	});

	test("an ingestion of a revision a replace has left behind records nothing and completes; the replace's own ingestion indexes the new text", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		const subject = definition(testDeps());
		await added(store);
		await Effect.runPromise(
			runService(
				replace,
				{ ...DOCUMENT, text: "an exchange is offered instead" },
				WRITER,
				store,
			),
		);
		expect(await run(store, subject, FLOW_ID, embedder)).toMatchObject({
			_tag: "Success",
			success: { id: ENTITY, chunks: 0 },
		});
		expect(embedder.calls).toHaveLength(0);
		const later = `${ENTITY}@2`;
		await Effect.runPromise(
			runFlow(subject, {
				store,
				id: `${NAME}:${later}`,
				input: { id: later },
				worker: "test",
			}).pipe(scriptedCorpus([], embedder)),
		);
		const facts = (await load(store, STORED)).map((fact) => fact.payload);
		expect(facts.map((fact) => fact.type)).toEqual(
			["Received", "Replaced", "Split", "Embedded", "Indexed"].map(
				(kind) => `${MODULE}${kind}`,
			),
		);
		expect(facts[2]).toMatchObject({
			chunks: [{ text: "an exchange is offered instead" }],
		});
	});

	test("a second ingestion of the same document records nothing more and calls no embedder", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		const subject = definition(testDeps());
		await added(store);
		await run(store, subject, FLOW_ID, embedder);
		const again = `${NAME}:again`;
		expect(await run(store, subject, again, embedder)).toMatchObject({
			_tag: "Success",
			success: { id: ENTITY, chunks: 0 },
		});
		expect(await load(store, STORED)).toHaveLength(4);
		expect(embedder.calls).toHaveLength(1);
		const completed = await steps(store, again);
		expect(completed.map((f) => f.payload.result)).toEqual([0, 0, 0]);
		for (const each of completed) expect(each.payload.reads).toEqual([STORED]);
	});

	test("an ingestion waiting at its pause under version 1, migrated to a version 2 that states how: no stage runs again, the embedder is not called again, and the document is indexed", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		await added(store);
		const waiting = await Effect.runPromise(
			Effect.flip(
				runFlow(definition(testDeps({ pause: "200 millis" })), {
					store,
					id: FLOW_ID,
					input: { id: ENTITY },
					worker: "test",
					interval: "1 millis",
				}).pipe(scriptedCorpus([], embedder)),
			),
		);
		expect(waiting).toMatchObject({ _tag: "Waiting", name: "pause" });
		const now = definition(testDeps());
		const later = flow(NAME, now.body, {
			version: "2",
			input: now.input,
			waits: now.waits,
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
			}).pipe(scriptedCorpus([], embedder)),
		);
		expect(result).toEqual({ id: ENTITY, chunks: 1 });
		expect((await load(store, STORED)).map((f) => f.kind)).toEqual([
			`${MODULE}Received`,
			`${MODULE}Split`,
			`${MODULE}Embedded`,
			`${MODULE}Indexed`,
		]);
		expect(embedder.calls).toHaveLength(1);
	});
});
