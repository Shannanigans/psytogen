import {
	type EmbeddingModel,
	JournalStore,
	type PostgresStore,
	postgresStore,
	query,
	rebuildReadModel,
	runFlow,
	runService,
	scriptedEmbedder,
} from "@psytogen/flow";
import { Effect, type Scope as Scoped } from "effect";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { entityId } from "../../src/modules/{{Module}}/facts.ts";
import {
	definition as ingest,
	NAME,
} from "../../src/modules/{{Module}}/flows/ingest.ts";
import { DIMS, embed } from "../../src/providers/models/gateways/embed.ts";
import { list{{Module}}Index } from "../../src/modules/{{Module}}/readModels/{{readModel}}.ts";
import * as registered from "../../src/modules/{{Module}}/registration.ts";
import { nearest } from "../../src/modules/{{Module}}/retrieval.ts";
import { sampleDocument } from "../../src/modules/{{Module}}/samples.ts";
import type { Scope } from "../../src/modules/{{Module}}/scope.ts";
import { replace } from "../../src/modules/{{Module}}/services/replace.ts";
import { search } from "../../src/modules/{{Module}}/services/search.ts";
import { withdraw } from "../../src/modules/{{Module}}/services/withdraw.ts";
import { pageOf } from "../../src/modules/Journal/page.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { projected, useFlows } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";
import { ingestedAsAdmin } from "../{{Module}}.ingested.ts";
import { scriptedCorpus } from "../{{Module}}.scripted.ts";

type Sql = PostgresStore["sql"];

const MODULE = "{{Module}}";

const KEY = `${MODULE}.{{readModel}}`;

const DOCUMENTS = Array.from({ length: 10 }, (_, i) =>
	sampleDocument(
		`${MODULE}-${i + 1}`,
		`${MODULE} ${i + 1}: a refund is issued within ${i + 1} days, and the courier scans parcel ${i + 1}.`,
	),
);

const nearTo = (near: readonly number[], id: string): EmbeddingModel => {
	const spread = scriptedEmbedder(near.length);
	return {
		id,
		dimensions: near.length,
		embed: (request) =>
			Effect.map(spread.embed(request), ({ vectors }) => ({
				vectors: vectors.map((each) => {
					const moved = near.map((value, at) => value + (each[at] ?? 0) / 10);
					const length = Math.hypot(...moved);
					return moved.map((value) => value / length);
				}),
				usage: { model: id, input: 0, output: 0 },
			})),
	};
};

const entry = registered.rebuilds.{{readModel}};
if (entry === undefined) throw new Error(`no rebuild entry ${KEY}`);

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scoped.Scope>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(
					projected(yield* postgresStore(url), [registered.registration]),
				);
			}),
		),
	);
}

const chunks = (sql: Sql) =>
	sql<{
		document_id: string;
		chunk: number;
		text: string;
		tsv: string | null;
		dims: number;
		embedding: string;
	}>`SELECT document_id, chunk, text, tsv::text AS tsv, vector_dims(embedding) AS dims, embedding::text AS embedding FROM {{chunk}} ORDER BY document_id, chunk`;

describe(`${KEY} on pgvector`, () => {
	test("ten documents ingested: a row a chunk, every column, both indexes; retrieved; rebuilt with no embedder call", async () => {
		await withTestDatabase(async (url) => {
			await withStore(url, (store) =>
				Effect.gen(function* () {
					const columns = yield* store.sql<{
						column: string;
						type: string;
					}>`SELECT a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type FROM pg_attribute a WHERE a.attrelid = '{{chunk}}'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`;
					expect(columns).toEqual([
						{ column: "document_id", type: "text" },
						{ column: "chunk", type: "integer" },
						{ column: "text", type: "text" },
						{ column: "tsv", type: "tsvector" },
						{ column: "embedding", type: `halfvec(${DIMS})` },
					]);
					const embedder = scriptedEmbedder(DIMS);
					useFlows(registered.registration.flows);
					for (const document of DOCUMENTS) {
						yield* ingestedAsAdmin(ingest(testDeps()), store, document).pipe(
							scriptedCorpus([], embedder),
						);
					}
					useFlows(undefined);
					expect(embedder.calls).toHaveLength(10);
					const sql = store.sql;
					const roots = yield* sql<{
						id: string;
						seq: number;
					}>`SELECT id, seq FROM {{index}} ORDER BY id`;
					expect(roots).toHaveLength(10);
					expect(roots.every((r) => r.seq === 4)).toBe(true);
					const live = yield* chunks(sql);
					expect(live).toHaveLength(10);
					for (const row of live) {
						const input = DOCUMENTS.find(
							(each) => entityId(each.id) === row.document_id,
						);
						expect(input).toBeDefined();
						expect(input?.text).toContain(row.text);
						expect(row.tsv).toContain("'refund'");
						expect(row.dims).toBe(DIMS);
					}
					const indexes = yield* sql<{
						indexname: string;
						indexdef: string;
					}>`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = '{{chunk}}' ORDER BY indexname`;
					expect(indexes.map((i) => i.indexname)).toEqual([
						"{{chunk}}_embedding_hnsw",
						"{{chunk}}_pkey",
						"{{chunk}}_tsv_gin",
					]);
					expect(indexes[0]?.indexdef).toContain(
						"hnsw (embedding halfvec_cosine_ops)",
					);
					expect(indexes[2]?.indexdef).toContain("gin (tsv)");
					const [question] = (yield* embedder.embed({
						values: [DOCUMENTS[2]?.text ?? ""],
					})).vectors;
					const sources = yield* nearest({
						text: DOCUMENTS[2]?.text ?? "",
						vector: question ?? [],
						model: embedder.id,
						k: 5,
						scope: { documents: "all" },
					}).pipe(Effect.provideService(JournalStore, store));
					expect(sources).toHaveLength(5);
					expect(sources[0]).toMatchObject({
						document: DOCUMENTS[2]?.id,
						chunk: 0,
						seq: 4,
					});
					expect(sources[0]?.text).toBe(DOCUMENTS[2]?.text);
					for (const source of sources) {
						expect(Math.round(source.score * 1e6) / 1e6).toBe(source.score);
					}
					const calls = embedder.calls.length;
					const done = yield* rebuildReadModel(store, entry, 4);
					expect(done).toMatchObject({
						entities: 10,
						deleted: 10,
						written: 10,
					});
					expect(embedder.calls).toHaveLength(calls);
					expect(yield* chunks(sql)).toEqual(live);
				}),
			);
		});
	}, 60_000);

	test("a replace and a withdrawal: the old text found by nothing from the replace's commit, the new text found once indexed and not before, a withdrawn document in no table, list or search; the list by owner on its indexed column, one of ada's first among sixty of bob's; the rebuild the same", async () => {
		await withTestDatabase(async (url) => {
			await withStore(url, (store) =>
				Effect.gen(function* () {
					const embedder = scriptedEmbedder(DIMS);
					useFlows(registered.registration.flows);
					const admin = (id: string) => ({
						source: "command" as const,
						user: { id, role: ADMIN },
					});
					const ingested = (id: string, text: string, by: string) =>
						ingestedAsAdmin(
							ingest(testDeps()),
							store,
							{ id, title: id, text },
							by,
						).pipe(scriptedCorpus([], embedder));
					yield* ingested("kept", "the lighthouse keeper logs the tide", "ada");
					yield* ingested("gone", "the lighthouse lamp is trimmed", "bob");
					for (let i = 0; i < 60; i += 1) {
						yield* ingested(
							`bob-${String(i).padStart(2, "0")}`,
							`filler ${i}`,
							"bob",
						);
					}
					const found = (text: string) =>
						Effect.map(
							Effect.flatMap(
								Effect.provideService(
									embed([text], "the query"),
									JournalStore,
									store,
								).pipe(scriptedCorpus([], embedder)),
								(embedded) =>
									nearest({
										text,
										vector: embedded.vectors[0] ?? [],
										model: embedded.model,
										k: 80,
										scope: { documents: "all" },
									}).pipe(Effect.provideService(JournalStore, store)),
							),
							(sources) =>
								sources.map((source) => `${source.document}: ${source.text}`),
						);
					const OLD = "kept: the lighthouse keeper logs the tide";
					const NEW = "kept: the harbour pilot boards at dawn";
					const listed = (scope: Scope, page = {}) =>
						list{{Module}}Index(scope, pageOf(page)).pipe(
							Effect.provideService(JournalStore, store),
						);
					expect(yield* found("lighthouse keeper")).toContain(OLD);
					const replaced = (revision: number, pause: number) =>
						Effect.gen(function* () {
							yield* runService(
								replace,
								{
									id: "kept",
									title: "kept",
									text: "the harbour pilot boards at dawn",
								},
								admin("ada"),
								store,
							);
							expect(yield* rows("kept")).toEqual([{ n: 0 }]);
							expect(
								yield* store.sql`SELECT stage FROM {{index}} WHERE id = ${entityId("kept")}`,
							).toEqual([{ stage: "split" }]);
							expect(
								(yield* found("lighthouse keeper")).filter((each) =>
									each.startsWith("kept:"),
								),
							).toEqual([]);
							yield* runFlow(ingest(testDeps({ pause })), {
								store,
								id: `${NAME}:kept@${revision}`,
								input: { id: `kept@${revision}` },
								worker: "test",
							}).pipe(
								scriptedCorpus([], embedder),
								Effect.timeout("3 seconds"),
								Effect.ignore,
							);
						});
					const rows = (id: string) =>
						store.sql<{
							n: number;
						}>`SELECT count(*)::int AS n FROM {{chunk}} WHERE document_id = ${entityId(id)}`;
					yield* replaced(2, 3_600_000);
					expect((yield* rows("kept"))[0]?.n).toBeGreaterThan(0);
					expect(yield* found("harbour pilot")).not.toContain(NEW);
					yield* replaced(3, 1);
					expect(yield* found("harbour pilot")).toContain(NEW);
					expect(yield* found("lighthouse keeper")).not.toContain(OLD);
					yield* runService(withdraw, { id: "gone" }, admin("bob"), store);
					expect(yield* rows("gone")).toEqual([{ n: 0 }]);
					expect(
						yield* store.sql`SELECT id FROM {{index}} WHERE id = ${entityId("gone")}`,
					).toEqual([]);
					expect(
						(yield* found("lighthouse lamp")).filter((each) =>
							each.startsWith("gone:"),
						),
					).toEqual([]);
					expect(
						yield* listed({ documents: "owned", by: "ada" }, { limit: 1 }),
					).toEqual({
						items: [{ id: "kept", title: "kept", stage: "indexed", seq: 11 }],
						next: "kept",
					});
					const bobs = yield* listed(
						{ documents: "owned", by: "bob" },
						{ limit: 50 },
					);
					expect(bobs.items.map((item) => item.id)).not.toContain("gone");
					expect(bobs.items).toHaveLength(50);
					expect(
						(yield* listed(
							{ documents: "all" },
							{ before: bobs.next, limit: 50 },
						)).items.map((item) => item.id),
					).toEqual([
						...Array.from({ length: 10 }, (_, i) => `bob-${50 + i}`),
						"kept",
					]);
					expect(yield* listed({ documents: "none" })).toEqual({ items: [] });
					const indexed = store.sql<{
						stage: string;
						state: { stage: string };
					}>`SELECT id, seq, "by", stage, title, model, state FROM {{index}} ORDER BY id`;
					const before = yield* indexed;
					const live = yield* chunks(store.sql);
					yield* rebuildReadModel(store, entry, 7);
					const after = yield* indexed;
					expect(after).toEqual(before);
					expect(after.filter((row) => row.stage !== row.state.stage)).toEqual(
						[],
					);
					expect(yield* chunks(store.sql)).toEqual(live);
				}),
			);
		});
	}, 120_000);

	test("five of five by the vector alone among sixty documents, each its own vector, another model embedded nearer, the planner held to the HNSW index: the query's model is a candidate's before the nearest are taken, and the scan's option ends with the statement", async () => {
		const question = "parcel courier refund";
		const ours = scriptedEmbedder(DIMS);
		const [vector = []] = Effect.runSync(
			ours.embed({ values: [question] }),
		).vectors;
		const theirs = nearTo(vector, "another");
		const nearer = Array.from({ length: 60 }, (_, i) =>
			sampleDocument(`${MODULE}-another-${i + 1}`, `${question} ${i + 1}`),
		);
		await withTestDatabase(async (url) => {
			await withStore(url, (store) =>
				Effect.gen(function* () {
					useFlows(registered.registration.flows);
					for (const [document, embedder] of [
						...DOCUMENTS.slice(0, 5).map((each) => [each, ours] as const),
						...nearer.map((each) => [each, theirs] as const),
					]) {
						yield* ingestedAsAdmin(ingest(testDeps()), store, document).pipe(
							scriptedCorpus([], embedder),
						);
					}
					useFlows(undefined);
					const one = yield* postgresStore(url, { maxConnections: 1 });
					const onOne = Effect.provideService(JournalStore, one);
					yield* query(
						(sql) => sql`SELECT set_config('enable_seqscan', 'off', false)`,
					).pipe(onOne);
					const found = yield* nearest({
						text: "",
						vector,
						model: ours.id,
						k: 5,
						scope: { documents: "all" },
					}).pipe(onOne);
					expect(found.map((source) => source.document).sort()).toEqual(
						DOCUMENTS.slice(0, 5)
							.map((each) => each.id)
							.sort(),
					);
					expect(
						yield* query(
							(sql) =>
								sql<{
									v: string | null;
								}>`SELECT current_setting('hnsw.iterative_scan', true) AS v`,
						).pipe(onOne),
					).toEqual([{ v: "off" }]);
				}),
			);
		});
	}, 60_000);

	test("an embedder answering what the chunk table cannot hold, vectors of another size, a NaN, or fewer vectors than texts: the ingestion held at embed in words saying which, no row written; a search refused in words saying which", async () => {
		const scripted = scriptedEmbedder(DIMS);
		const answering = (
			id: string,
			vectorsOf: (vectors: number[][]) => number[][],
		): EmbeddingModel => ({
			id,
			dimensions: DIMS,
			embed: (request) =>
				Effect.map(scripted.embed(request), ({ vectors }) => ({
					vectors: vectorsOf(vectors.map((each) => [...each])),
					usage: { model: id, input: 0, output: 0 },
				})),
		});
		for (const [embedder, why] of [
			[
				scriptedEmbedder(DIMS + 1),
				`the embedder answered vectors of ${DIMS + 1} values, and {{chunk}} holds vectors of ${DIMS}`,
			],
			[
				answering("nan", (vectors) =>
					vectors.map((each) => [Number.NaN, ...each.slice(1)]),
				),
				"the embedder answered a vector holding a value that is no finite number at half precision",
			],
			[
				answering("short", (vectors) => vectors.slice(1)),
				"the embedder answered 0 vectors for 1 texts",
			],
		] as const) {
			await withTestDatabase(async (url) => {
				await withStore(url, (store) =>
					Effect.gen(function* () {
						useFlows(registered.registration.flows);
						const ran = yield* Effect.result(
							ingestedAsAdmin(
								ingest(testDeps()),
								store,
								sampleDocument(
									`${MODULE}-1`,
									"a refund is issued within a day.",
								),
							).pipe(scriptedCorpus([], embedder)),
						);
						useFlows(undefined);
						expect(ran).toMatchObject({
							_tag: "Failure",
							failure: { _tag: "StepFailed", step: "embed", attempts: 3 },
						});
						expect(JSON.stringify(ran)).toContain(why);
						expect(yield* chunks(store.sql)).toEqual([]);
						expect(yield* store.sql`SELECT stage FROM {{index}}`).toEqual([
							{ stage: "embed" },
						]);
						const searched = yield* Effect.flip(
							runService(
								search,
								{ query: "refund" },
								{ source: "command", user: { id: "root", role: ADMIN } },
								store,
							).pipe(scriptedCorpus([], embedder)),
						);
						expect(searched).toMatchObject({
							reason: "the query could not be embedded",
							next: "search again later",
						});
					}),
				);
			});
		}
	}, 60_000);
});
