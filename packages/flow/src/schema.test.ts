import { Effect, Exit } from "effect";
import { describe, expect, test } from "vitest";
import { memoryStore } from "./memory.js";
import {
	addColumn,
	ddl,
	derivedTable,
	formOf,
	requiredTables,
} from "./schema.js";
import type { FoundTable } from "./store.js";
import { missingPieces, pieceLine, SchemaMismatch } from "./store.js";

/** The bytes of every project's first migration, never written again to match `ddl`. */
const FACTS_TABLE_FIRST = `CREATE TABLE IF NOT EXISTS facts (
	id bigserial PRIMARY KEY,
	entity_id text NOT NULL,
	seq integer NOT NULL,
	kind text NOT NULL,
	payload jsonb NOT NULL,
	recorded_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (entity_id, seq)
)`;
const FACTS_TABLE_2 = `CREATE TABLE IF NOT EXISTS facts (
	id bigserial PRIMARY KEY,
	entity_id text NOT NULL,
	seq integer NOT NULL,
	kind text NOT NULL,
	payload jsonb NOT NULL,
	recorded_at timestamptz NOT NULL DEFAULT now(),
	version integer NOT NULL DEFAULT 1,
	UNIQUE (entity_id, seq)
)`;
const TX = "tx bigint NOT NULL DEFAULT ((pg_current_xact_id())::text)::bigint";
const FACTS_TABLE = FACTS_TABLE_2.replace(
	"DEFAULT 1,\n",
	`DEFAULT 1,\n\t${TX},\n`,
);
const FACTS_TABLE_14 = FACTS_TABLE.replace(
	`${TX},\n`,
	`${TX},\n\terased_at timestamptz,\n`,
);
const ADD_ERASED =
	"ALTER TABLE facts ADD COLUMN IF NOT EXISTS erased_at timestamptz";
const ADD_VERSION =
	"ALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1";
const ADD_TX = `ALTER TABLE facts ADD COLUMN IF NOT EXISTS ${TX}`;
const FEED_INDEX =
	"CREATE INDEX IF NOT EXISTS facts_feed ON facts (kind, tx, id)";
const FACTS_KIND_INDEX =
	"CREATE INDEX IF NOT EXISTS facts_kind_entity ON facts (kind, entity_id)";
const KEY = "(payload ->> 'key'::text)";
const NAME = "(payload ->> 'name'::text)";
const SIGNALS = "kind = 'message_received'::text";
const KEYED = `${SIGNALS} AND payload ? 'key'::text`;
const FACTS_SIGNAL_INDEXES = [
	`CREATE INDEX IF NOT EXISTS facts_message_key ON facts (entity_id, ${KEY}) WHERE ${KEYED}`,
	`CREATE INDEX IF NOT EXISTS facts_message_name ON facts (entity_id, ${NAME}, seq) WHERE ${SIGNALS}`,
];
const FROM = "(payload ->> 'from'::text)";
const MESSAGES = `${SIGNALS} AND ${NAME} = 'message'::text`;
const FROM_INDEX = `CREATE INDEX IF NOT EXISTS facts_message_from ON facts (entity_id, ${FROM}, recorded_at) WHERE ${MESSAGES}`;

type FoundIndex = FoundTable["indexes"][number];

const index = (
	name: string,
	columns: ReadonlyArray<string>,
	flags: Partial<Pick<FoundIndex, "unique" | "primary" | "where">> = {},
): FoundIndex => ({
	name,
	columns,
	unique: flags.unique ?? false,
	primary: flags.primary ?? false,
	where: flags.where ?? null,
});

const asSetUp: FoundTable = {
	columns: [
		{ name: "id", type: "bigint", nullable: false },
		{ name: "entity_id", type: "text", nullable: false },
		{ name: "seq", type: "integer", nullable: false },
		{ name: "kind", type: "text", nullable: false },
		{ name: "payload", type: "jsonb", nullable: false },
		{ name: "recorded_at", type: "timestamp with time zone", nullable: false },
		{ name: "version", type: "integer", nullable: false },
		{ name: "tx", type: "bigint", nullable: false },
		{
			name: "erased_at",
			type: "timestamp with time zone",
			nullable: true,
		},
	],
	indexes: [
		index("facts_pkey", ["id"], { unique: true, primary: true }),
		index("facts_entity_id_seq_key", ["entity_id", "seq"], { unique: true }),
		index("facts_kind_entity", ["kind", "entity_id"]),
		index("facts_message_key", ["entity_id", KEY], { where: KEYED }),
		index("facts_message_name", ["entity_id", NAME, "seq"], { where: SIGNALS }),
		index("facts_feed", ["kind", "tx", "id"]),
		index("facts_message_from", ["entity_id", FROM, "recorded_at"], {
			where: MESSAGES,
		}),
	],
};

const lines = (found: FoundTable | undefined) =>
	missingPieces(requiredTables.facts, found).map(pieceLine);

const without = (name: string): FoundTable => ({
	...asSetUp,
	indexes: asSetUp.indexes.filter((held) => held.name !== name),
});

const withFence = (held: FoundIndex): FoundTable => ({
	...without("facts_entity_id_seq_key"),
	indexes: [...without("facts_entity_id_seq_key").indexes, held],
});

describe("the shape the engine requires", () => {
	test("ddl(requiredTables.facts) is the table whole, each column added to a table made before it, and the index", () => {
		expect(ddl(requiredTables.facts)).toEqual([
			FACTS_TABLE_14,
			ADD_VERSION,
			ADD_TX,
			ADD_ERASED,
			FACTS_KIND_INDEX,
			...FACTS_SIGNAL_INDEXES,
			FEED_INDEX,
			FROM_INDEX,
		]);
	});

	test("the shape's first form is the two statements setup ran before version, byte for byte; version is form 2's", () => {
		expect(ddl(formOf(requiredTables.facts, 1))).toEqual([
			FACTS_TABLE_FIRST,
			FACTS_KIND_INDEX,
		]);
		const version = requiredTables.facts.columns.find(
			(column) => column.name === "version",
		);
		expect(version).toEqual({
			name: "version",
			type: "integer",
			nullable: false,
			default: "1",
			added: 2,
		});
		expect(version && addColumn(requiredTables.facts, version)).toBe(
			ADD_VERSION,
		);
		expect(ddl(formOf(requiredTables.facts, 2))).toEqual([
			FACTS_TABLE_2,
			ADD_VERSION,
			FACTS_KIND_INDEX,
		]);
		const tx = requiredTables.facts.columns.at(-2);
		expect(tx && addColumn(requiredTables.facts, tx)).toBe(ADD_TX);
		expect(ddl(formOf(requiredTables.facts, 3))).toEqual([
			FACTS_TABLE,
			ADD_VERSION,
			ADD_TX,
			FACTS_KIND_INDEX,
			...FACTS_SIGNAL_INDEXES,
			FEED_INDEX,
		]);
		expect(formOf(requiredTables.facts, 14)).toEqual(requiredTables.facts);
		expect(Object.isFrozen(formOf(requiredTables.facts, 1).columns)).toBe(true);
	});

	test("the data is frozen to its leaves: the record, each table, column, key and list of columns", () => {
		const facts = requiredTables.facts;
		expect(Object.isFrozen(requiredTables)).toBe(true);
		expect(Object.isFrozen(facts)).toBe(true);
		expect(Object.isFrozen(facts.columns)).toBe(true);
		expect(facts.columns.every((column) => Object.isFrozen(column))).toBe(true);
		expect(Object.isFrozen(facts.primaryKey)).toBe(true);
		for (const key of [...facts.unique, ...facts.indexes]) {
			expect(Object.isFrozen(key)).toBe(true);
			expect(Object.isFrozen(key.columns)).toBe(true);
		}
		expect(Object.isFrozen(derivedTable("totals").columns[0])).toBe(true);
	});

	test("a derived table holds id, its primary key, and seq, both not null, and nothing else", () => {
		expect(derivedTable("totals")).toEqual({
			name: "totals",
			columns: [
				{ name: "id", type: "text", nullable: false },
				{ name: "seq", type: "integer", nullable: false },
			],
			primaryKey: ["id"],
			unique: [],
			indexes: [],
		});
	});

	test("the table as setup makes it lacks nothing; an extra column and an extra index pass", () => {
		expect(lines(asSetUp)).toEqual([]);
		expect(
			lines({
				columns: [
					...asSetUp.columns,
					{ name: "note", type: "text", nullable: true },
				],
				indexes: [...asSetUp.indexes, index("facts_note", ["note"])],
			}),
		).toEqual([]);
	});

	test("each piece absent is one line: the table, a column, the unique, the index, the primary key", () => {
		expect(lines(undefined)).toEqual(["facts: the table expected, none found"]);
		expect(
			lines({
				...asSetUp,
				columns: asSetUp.columns.filter((column) => column.name !== "seq"),
			}),
		).toEqual(["facts.seq: integer expected, none found"]);
		expect(lines(without("facts_entity_id_seq_key"))).toEqual([
			"facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, none found",
		]);
		expect(lines(without("facts_kind_entity"))).toEqual([
			"facts index facts_kind_entity: (kind, entity_id) expected, none found",
		]);
		expect(lines(without("facts_pkey"))).toEqual([
			"facts primary key: (id) expected, none found",
		]);
	});

	test("a unique made as an index passes; under another name, on its columns in another order, not unique or partial, it is named with what was found", () => {
		const fence = ["entity_id", "seq"];
		expect(
			lines(
				withFence(index("facts_entity_id_seq_key", fence, { unique: true })),
			),
		).toEqual([]);
		expect(
			lines(withFence(index("facts_fence", fence, { unique: true }))),
		).toEqual([
			"facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, facts_fence (entity_id, seq) unique found",
		]);
		expect(
			lines(
				withFence(
					index("facts_entity_id_seq_key", ["seq", "entity_id"], {
						unique: true,
					}),
				),
			),
		).toEqual([
			"facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, (seq, entity_id) unique found",
		]);
		expect(lines(withFence(index("facts_entity_id_seq_key", fence)))).toEqual([
			"facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, (entity_id, seq) found",
		]);
		expect(
			lines(
				withFence(
					index("facts_entity_id_seq_key", fence, {
						unique: true,
						where: "seq > 0",
					}),
				),
			),
		).toEqual([
			"facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, (entity_id, seq) unique where seq > 0 found",
		]);
		expect(
			lines({
				...without("facts_message_name"),
				indexes: [
					...without("facts_message_name").indexes,
					index("facts_message_name", ["entity_id", NAME, "seq"]),
				],
			}),
		).toEqual([
			`facts index facts_message_name: (entity_id, ${NAME}, seq) where ${SIGNALS} expected, (entity_id, ${NAME}, seq) found`,
		]);
	});

	test("a column of another type, or of the other nullability, is named", () => {
		const seq = (type: string, nullable: boolean): FoundTable => ({
			...asSetUp,
			columns: asSetUp.columns.map((column) =>
				column.name === "seq" ? { name: "seq", type, nullable } : column,
			),
		});
		expect(lines(seq("bigint", false))).toEqual([
			"facts.seq: integer expected, bigint found",
		]);
		expect(lines(seq("integer", true))).toEqual([
			"facts.seq: NOT NULL expected, nullable found",
		]);
	});

	test("the memory store's verify passes; SchemaMismatch's message is one line per piece", async () => {
		const exit = await Effect.runPromiseExit(
			memoryStore().verify([requiredTables.facts, derivedTable("totals")]),
		);
		expect(Exit.isSuccess(exit)).toBe(true);
		const mismatch = new SchemaMismatch({
			missing: [
				...missingPieces(requiredTables.facts, without("facts_kind_entity")),
				...missingPieces(derivedTable("totals"), undefined),
			],
		});
		expect(mismatch.message).toBe(
			[
				"facts index facts_kind_entity: (kind, entity_id) expected, none found",
				"totals: the table expected, none found",
			].join("\n"),
		);
	});
});
