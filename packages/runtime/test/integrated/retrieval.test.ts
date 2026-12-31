import { JournalStore, postgresStore } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import {
	dimsOf,
	type Nearest,
	nearestIn,
	type Source,
} from "../../src/retrieval.js";

const PGVECTOR =
	process.env.GENERATED_DATABASE_URL ??
	"postgres://postgres:postgres@localhost:5433/postgres";

const TABLES = { index: "probe_index", chunk: "probe_chunk" };

const MODEL = "probe-model";

const RRF = (...ranks: number[]) =>
	Math.round(ranks.reduce((sum, r) => sum + 1 / (60 + r), 0) * 1e6) / 1e6;

const rows: ReadonlyArray<
	readonly [string, string, string, number, string, readonly number[]]
> = [
	["a", "ada", "found", 0, "parcel for ada", [0.6, 0.8, 0]],
	["a", "ada", "found", 1, "a box for ada", [0, 1, 0]],
	["b", "bob", "found", 0, "parcel parcel for bob", [1, 0, 0]],
	["c", "ada", "withdrawn", 0, "parcel withdrawn", [1, 0, 0]],
	...Array.from(
		{ length: 60 },
		(_, i) =>
			[
				"crowd",
				"bob",
				"found",
				i,
				`parcel parcel parcel crowd ${i}`,
				[1, 0, 0.001 * i],
			] as const,
	),
];

const DDL = [
	`CREATE EXTENSION IF NOT EXISTS vector`,
	`CREATE TABLE IF NOT EXISTS probe_index (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, "by" TEXT, stage TEXT NOT NULL, model TEXT)`,
	`CREATE TABLE IF NOT EXISTS probe_chunk (document_id TEXT NOT NULL REFERENCES probe_index(id), chunk INTEGER NOT NULL, text TEXT NOT NULL, tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED, embedding halfvec(3), PRIMARY KEY (document_id, chunk))`,
	`CREATE INDEX IF NOT EXISTS probe_chunk_hnsw ON probe_chunk USING hnsw (embedding halfvec_cosine_ops)`,
];

const searched = (url: string, asked: Partial<Nearest>) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				for (const statement of DDL) yield* store.sql.unsafe(statement);
				const [held] =
					yield* store.sql`SELECT count(*)::int AS n FROM probe_index`;
				if (held?.n === 0) {
					for (const [id, by, stage, chunk, text, vector] of rows) {
						yield* store.sql`INSERT INTO probe_index (id, seq, "by", stage, model) VALUES (${id}, 1, ${by}, ${stage}, ${MODEL}) ON CONFLICT (id) DO NOTHING`;
						yield* store.sql`INSERT INTO probe_chunk (document_id, chunk, text, embedding) VALUES (${id}, ${chunk}, ${text}, ${`[${vector.join(",")}]`}::halfvec)`;
					}
				}
				return yield* nearestIn(TABLES, {
					text: "parcel",
					vector: [1, 0, 0],
					model: MODEL,
					k: 5,
					...asked,
				}).pipe(Effect.provideService(JournalStore, store));
			}),
		),
	);

const places = (found: ReadonlyArray<{ document: string; chunk: number }>) =>
	found.map((each) => `${each.document}#${each.chunk}`);

test("nearestIn on pgvector: a corpus's call ranks as before, by its stages and owner; documents filters inside both rankings, so another's nearer rows, however many, are never ranked nor crowd the asked ones out; after continues a page where the last ended; with no text, by meaning alone", async () => {
	await withTestDatabase(async (url) => {
		const owned = await searched(url, { found: ["found"], by: "ada" });
		expect(
			owned.map((each) => [each.document, each.chunk, each.score]),
		).toEqual([
			["a", 0, RRF(1, 1)],
			["a", 1, RRF(2)],
		]);
		const corpus = await searched(url, { found: ["found"], k: 3 });
		expect(places(corpus)).toEqual(["crowd#0", "crowd#1", "crowd#2"]);
		expect(corpus.every((each) => each.document !== "c")).toBe(true);
		const named = await searched(url, { documents: ["a"], k: 10 });
		expect(places(named)).toEqual(["a#0", "a#1"]);
		const both = await searched(url, { documents: ["a", "b"], k: 10 });
		expect(places(both)).toEqual(["b#0", "a#0", "a#1"]);
		const [first] = await searched(url, { documents: ["a", "b"], k: 1 });
		if (first === undefined) throw new Error("no first row");
		const rest = await searched(url, {
			documents: ["a", "b"],
			k: 10,
			after: {
				score: first.score,
				document: first.document,
				chunk: first.chunk,
			},
		});
		expect(places(rest)).toEqual(["a#0", "a#1"]);
		const staged = await searched(url, { documents: ["c"], k: 10 });
		expect(places(staged)).toEqual(["c#0"]);
		const meant = await searched(url, {
			documents: ["a", "b"],
			k: 10,
			text: undefined,
		});
		expect(
			meant.map((each) => [each.document, each.chunk, each.score]),
		).toEqual([
			["b", 0, RRF(1)],
			["a", 0, RRF(2)],
			["a", 1, RRF(3)],
		]);
	}, PGVECTOR);
});

const CROWD = { index: "crowd_index", chunk: "crowd_chunk" };

const DIMS = 16;

const padded = (...values: number[]) =>
	`[${[...values, ...new Array<number>(DIMS - values.length).fill(0)].join(",")}]`;

const crowded = (url: string, asked: ReadonlyArray<Partial<Nearest>>) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				const { sql } = store;
				yield* sql.unsafe(`CREATE EXTENSION IF NOT EXISTS vector`);
				yield* sql.unsafe(
					`CREATE TABLE crowd_index (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, "by" TEXT, stage TEXT NOT NULL, model TEXT)`,
				);
				yield* sql.unsafe(
					`CREATE TABLE crowd_chunk (document_id TEXT NOT NULL REFERENCES crowd_index(id), chunk INTEGER NOT NULL, text TEXT NOT NULL, tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED, embedding halfvec(${DIMS}), PRIMARY KEY (document_id, chunk))`,
				);
				yield* sql`INSERT INTO crowd_index (id, seq, "by", stage, model) SELECT owner || '-' || g, 1, owner, 'found', ${MODEL} FROM (VALUES ('ada'), ('bob')) o(owner), generate_series(0, 30) g`;
				yield* sql`INSERT INTO crowd_chunk (document_id, chunk, text, embedding) VALUES ('ada-3', 1, 'ada one', ${padded(0.6, 0.8)}::halfvec), ('ada-3', 2, 'ada two', ${padded(0.5, 0.866)}::halfvec)`;
				yield* sql`INSERT INTO crowd_chunk (document_id, chunk, text, embedding) SELECT 'ada-' || (g % 31), 1000 + g, 'ada far', (${padded(0.3, 0.95)})::halfvec FROM generate_series(1, 30000) g`;
				yield* sql`INSERT INTO crowd_chunk (document_id, chunk, text, embedding) SELECT 'bob-' || (g % 31), g, 'bob near', ('[1,' || (0.05 + (g % 1000) / 100000.0) || ',' || ((g % 7) / 1000.0) || ${",0".repeat(DIMS - 3)} || ']')::halfvec FROM generate_series(1, 25000) g`;
				yield* sql.unsafe(
					`CREATE INDEX crowd_chunk_hnsw ON crowd_chunk USING hnsw (embedding halfvec_cosine_ops)`,
				);
				yield* sql.unsafe(`ANALYZE crowd_index`);
				yield* sql.unsafe(`ANALYZE crowd_chunk`);
				return yield* Effect.gen(function* () {
					const held = {
						dims: yield* dimsOf(CROWD.chunk),
						none: yield* dimsOf("no_such_table"),
					};
					const search = (each: Partial<Nearest>) =>
						nearestIn(CROWD, {
							text: "zz",
							vector: [1, ...new Array<number>(DIMS - 1).fill(0)],
							model: MODEL,
							k: 10,
							...each,
						});
					const found: Array<ReadonlyArray<Source>> = [];
					for (const each of asked) {
						found.push(yield* search(each));
					}
					const unnamed = yield* search({ documents: [] });
					return { held, found, unnamed };
				}).pipe(Effect.provideService(JournalStore, store));
			}),
		),
	);

test("nearestIn on pgvector: a search narrowed to an owner's documents, by documents or by, ranks their rows exactly however many nearer rows of another lie past the scan's reach, and never another's; no documents named, none found; dimsOf reads the size the column states", async () => {
	await withTestDatabase(async (url) => {
		const window = Array.from({ length: 31 }, (_, g) => `ada-${g}`);
		const { held, found, unnamed } = await crowded(url, [
			{ documents: window },
			{ by: "ada", found: ["found"] },
		]);
		expect(held).toEqual({ dims: DIMS, none: undefined });
		expect(unnamed).toEqual([]);
		for (const each of found) {
			expect(each).toHaveLength(10);
			expect(places(each).slice(0, 2)).toEqual(["ada-3#1", "ada-3#2"]);
			expect(each.every((row) => row.document.startsWith("ada-"))).toBe(true);
		}
	}, PGVECTOR);
});
