import { Cause, Effect, Exit } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import type {
	MissingPiece,
	PostgresStore,
	RequiredTable,
} from "../../src/index.js";
import {
	postgresStore,
	requiredTables,
	SchemaMismatch,
} from "../../src/index.js";
import type { InstanceRow } from "../../src/instances.js";
import { withTestDatabase } from "../database.ts";

/** As Prisma 7.10.1's `migrate dev` wrote it. */
const PRISMA_MIGRATION = `-- CreateTable
CREATE TABLE "facts" (
    "id" BIGSERIAL NOT NULL,
    "entity_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "facts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "facts_kind_entity" ON "facts"("kind", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "facts_entity_id_seq_key" ON "facts"("entity_id", "seq");
`;

const VERSION_MIGRATION = `-- The columns @psytogen/flow's shape added in its form 2, as its own setup adds them (\`ddl\`).
ALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
`;

const SIGNAL_MIGRATION = `ALTER TABLE facts ADD COLUMN IF NOT EXISTS tx bigint NOT NULL DEFAULT ((pg_current_xact_id())::text)::bigint;

CREATE INDEX IF NOT EXISTS facts_feed ON facts (kind, tx, id);

CREATE INDEX IF NOT EXISTS facts_message_key ON facts (entity_id, (payload ->> 'key'::text)) WHERE kind = 'message_received'::text AND payload ? 'key'::text;

CREATE INDEX IF NOT EXISTS facts_message_name ON facts (entity_id, (payload ->> 'name'::text), seq) WHERE kind = 'message_received'::text;
`;

const FROM_MIGRATION = `CREATE INDEX IF NOT EXISTS facts_message_from ON facts (entity_id, (payload ->> 'from'::text), recorded_at) WHERE kind = 'message_received'::text AND (payload ->> 'name'::text) = 'message'::text;
`;
const ERASED_MIGRATION = `ALTER TABLE facts ADD COLUMN IF NOT EXISTS erased_at timestamptz;
`;
const OPEN_MIGRATION = `CREATE INDEX IF NOT EXISTS instances_open ON instances (state, COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE "C") WHERE state = ANY (ARRAY['open'::text, 'running'::text, 'retrying'::text, 'waiting'::text, 'failing'::text, 'held'::text]);
`;
const PARENT_MIGRATION = `CREATE INDEX IF NOT EXISTS instances_parent ON instances (parent, started_at, id COLLATE "C") WHERE parent IS NOT NULL AND state <> 'closed'::text;
`;
const HELD_MIGRATION = `CREATE INDEX IF NOT EXISTS instances_held ON instances ((fold #>> '{now,hold,payload,reason}'::text[]), COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE "C") WHERE state = 'held'::text;
`;
const INSTANCE_VERSION_MIGRATION = `ALTER TABLE instances ADD COLUMN IF NOT EXISTS version text;

UPDATE instances SET version = (SELECT payload ->> 'version' FROM facts WHERE entity_id = instances.id AND seq = 1) WHERE version IS NULL;

ALTER TABLE instances ALTER COLUMN version SET NOT NULL;
`;
const OVER_MIGRATION = `UPDATE instances SET state = 'ended', fold = jsonb_set(fold, '{now,how}', '"ended"') WHERE state = 'failed' AND (SELECT payload ? 'reason' FROM facts WHERE entity_id = instances.id AND seq = (instances.fold #>> '{now,end,seq}'::text[])::integer) AND to_regclass(quote_ident(current_schema()) || '.instances_over') IS NULL;

CREATE INDEX IF NOT EXISTS instances_over ON instances (state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text]);

DROP INDEX IF EXISTS instances_ended, instances_failed;

CREATE INDEX IF NOT EXISTS instances_flow_over ON instances (flow, state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text]);

DROP INDEX IF EXISTS instances_flow_ended;
`;
const ENDED_AS_FAILED =
	"UPDATE instances SET state = 'failed', fold = jsonb_set(fold, '{now,how}', '\"failed\"') WHERE state = 'ended';";
const FORM_TWELVE = `DROP INDEX instances_over, instances_flow_over;
CREATE INDEX instances_ended ON instances (state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'closed'::text]);
CREATE INDEX instances_flow_ended ON instances (flow, state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'closed'::text]);
CREATE INDEX instances_failed ON instances ((fold #> '{now,end,at}'::text[])) WHERE state = 'failed'::text;
${ENDED_AS_FAILED}
`;

const SIGNAL_KEY: MissingPiece = {
	table: "facts",
	index: "facts_message_key",
	expected:
		"(entity_id, (payload ->> 'key'::text)) where kind = 'message_received'::text AND payload ? 'key'::text",
};

const SIGNAL_NAME: MissingPiece = {
	table: "facts",
	index: "facts_message_name",
	expected:
		"(entity_id, (payload ->> 'name'::text), seq) where kind = 'message_received'::text",
};

const MESSAGE_FROM: MissingPiece = {
	table: "facts",
	index: "facts_message_from",
	expected:
		"(entity_id, (payload ->> 'from'::text), recorded_at) where kind = 'message_received'::text AND (payload ->> 'name'::text) = 'message'::text",
};

const withStore = <A, E>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, E>,
) =>
	Effect.runPromiseExit(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

async function indexesOf(url: string, table: string): Promise<string[]> {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const { rows } = await client.query<{ name: string }>(
			"SELECT indexname AS name FROM pg_indexes WHERE tablename = $1 ORDER BY indexname",
			[table],
		);
		return rows.map((row) => row.name);
	} finally {
		await client.end();
	}
}

async function alter(url: string, statements: string): Promise<void> {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		await client.query(statements);
	} finally {
		await client.end();
	}
}

async function verified(
	url: string,
	prepare: { readonly setup: boolean; readonly statements?: string },
	tables: ReadonlyArray<RequiredTable> = [requiredTables.facts],
): Promise<ReadonlyArray<MissingPiece>> {
	if (prepare.setup) {
		const set = await withStore(url, (store) => store.setup);
		expect(Exit.isSuccess(set)).toBe(true);
	}
	if (prepare.statements !== undefined) await alter(url, prepare.statements);
	const exit = await withStore(url, (store) => store.verify(tables));
	if (Exit.isSuccess(exit)) return [];
	const error = Cause.squash(exit.cause);
	expect(error).toBeInstanceOf(SchemaMismatch);
	return (error as SchemaMismatch).missing;
}

const FENCE: MissingPiece = {
	table: "facts",
	unique: "facts_entity_id_seq_key",
	expected: "(entity_id, seq) unique",
};

describe("verify on Postgres", () => {
	test("a fresh database: the facts table named", async () => {
		await withTestDatabase(async (url) => {
			expect(await verified(url, { setup: false })).toEqual([
				{ table: "facts", expected: "the table" },
			]);
		});
	});

	test("after setup: passes, so Postgres named the unnamed unique facts_entity_id_seq_key", async () => {
		await withTestDatabase(async (url) => {
			expect(await verified(url, { setup: true })).toEqual([]);
		});
	});

	test("seq dropped: the column and the unique and the index by name Postgres drops with it, nothing else", async () => {
		await withTestDatabase(async (url) => {
			expect(
				await verified(url, {
					setup: true,
					statements: "ALTER TABLE facts DROP COLUMN seq",
				}),
			).toEqual([
				{ table: "facts", column: "seq", expected: "integer" },
				FENCE,
				SIGNAL_NAME,
			]);
		});
	});

	test("the unique constraint dropped: it alone named", async () => {
		await withTestDatabase(async (url) => {
			expect(
				await verified(url, {
					setup: true,
					statements:
						"ALTER TABLE facts DROP CONSTRAINT facts_entity_id_seq_key",
				}),
			).toEqual([FENCE]);
		});
	});

	test("the index dropped: it alone named", async () => {
		await withTestDatabase(async (url) => {
			expect(
				await verified(url, {
					setup: true,
					statements: "DROP INDEX facts_kind_entity",
				}),
			).toEqual([
				{
					table: "facts",
					index: "facts_kind_entity",
					expected: "(kind, entity_id)",
				},
			]);
		});
	});

	test("a column and an index on it added: passes", async () => {
		await withTestDatabase(async (url) => {
			expect(
				await verified(url, {
					setup: true,
					statements:
						"ALTER TABLE facts ADD COLUMN note text; CREATE INDEX facts_note ON facts (note)",
				}),
			).toEqual([]);
		});
	});

	test("an instances table of form 12, an end from outside `failed` in it as a crash is: setup, run twice, leaves the one `ended`, the other `failed`, each row as its journal folds, and the three indexes it replaces gone; an end a process on the package before wrote after it is brought over by dropping instances_over and running the generated project's thirteenth engine migration", async () => {
		await withTestDatabase(async (url) => {
			const instances = [requiredTables.instances];
			const outside = "End.stopped:1";
			const crashed = "End.crashed:1";
			const rows = async () => {
				const client = new pg.Client({ connectionString: url });
				await client.connect();
				try {
					return (
						await client.query<InstanceRow>(
							"SELECT * FROM instances ORDER BY id",
						)
					).rows;
				} finally {
					await client.end();
				}
			};
			const states = async () =>
				(await rows()).map(({ id, state }) => [id, state]);
			const brought = [
				[crashed, "failed"],
				[outside, "ended"],
			];
			await withStore(url, (store) =>
				Effect.andThen(
					store.setup,
					store.append(
						[outside, crashed].map((entityId) => ({
							entityId,
							facts: [
								{
									type: "flow_started",
									flow: "End.flow",
									input: {},
									version: "1",
								},
								{
									type: "flow_failed",
									error: "x",
									...(entityId === outside ? { reason: "x" } : {}),
								},
							],
						})),
					),
				),
			);
			const folded = await rows();
			const shape = await indexesOf(url, "instances");
			expect(shape).not.toContain("instances_ended");
			expect(shape).not.toContain("instances_flow_ended");

			await alter(url, FORM_TWELVE);
			expect((await states()).map(([, state]) => state)).toEqual([
				"failed",
				"failed",
			]);
			expect(await verified(url, { setup: true }, instances)).toEqual([]);
			expect(await verified(url, { setup: true }, instances)).toEqual([]);
			expect(await states()).toEqual(brought);
			expect(await rows()).toEqual(folded);
			expect(await indexesOf(url, "instances")).toEqual(shape);

			await alter(url, ENDED_AS_FAILED);
			expect(await verified(url, { setup: true }, instances)).toEqual([]);
			expect(await states()).not.toEqual(brought);
			await alter(url, `DROP INDEX instances_over;\n${OVER_MIGRATION}`);
			expect(await verified(url, { setup: false }, instances)).toEqual([]);
			expect(await rows()).toEqual(folded);
		});
	});

	test("the instances table after setup: its open rows' index dropped, it alone named, its id with its collation; made again with its id in the database's collation, named with what stands; made by the generated project's sixth engine migration, passes", async () => {
		await withTestDatabase(async (url) => {
			const instances = [requiredTables.instances];
			const due = "state, COALESCE(due, 'infinity'::timestamp with time zone)";
			const where =
				"state = ANY (ARRAY['open'::text, 'running'::text, 'retrying'::text, 'waiting'::text, 'failing'::text, 'held'::text])";
			const open: MissingPiece = {
				table: "instances",
				index: "instances_open",
				expected: `(${due}, id COLLATE "C") where ${where}`,
			};
			expect(await verified(url, { setup: true }, instances)).toEqual([]);
			expect(
				await verified(
					url,
					{ setup: false, statements: "DROP INDEX instances_open" },
					instances,
				),
			).toEqual([open]);
			expect(
				await verified(
					url,
					{
						setup: false,
						statements: `CREATE INDEX instances_open ON instances (${due}, id) WHERE ${where}`,
					},
					instances,
				),
			).toEqual([{ ...open, found: `(${due}, id) where ${where}` }]);
			expect(
				await verified(
					url,
					{
						setup: false,
						statements: `DROP INDEX instances_open;\n${OPEN_MIGRATION}`,
					},
					instances,
				),
			).toEqual([]);
		});
	});

	test.each([
		{
			what: "children's",
			index: "instances_parent",
			columns: 'parent, started_at, id COLLATE "C"',
			where: "parent IS NOT NULL AND state <> 'closed'::text",
			ordinal: "eighth",
			migration: PARENT_MIGRATION,
		},
		{
			what: "ended rows'",
			index: "instances_over",
			columns: `state, (fold #> '{now,end,at}'::text[]), id COLLATE "C"`,
			where:
				"state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text])",
			ordinal: "thirteenth",
			migration: OVER_MIGRATION,
		},
		{
			what: "flows' ended rows'",
			index: "instances_flow_over",
			columns: `flow, state, (fold #> '{now,end,at}'::text[]), id COLLATE "C"`,
			where:
				"state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text])",
			ordinal: "thirteenth",
			migration: OVER_MIGRATION,
		},
		{
			what: "held rows'",
			index: "instances_held",
			columns: `(fold #>> '{now,hold,payload,reason}'::text[]), COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE "C"`,
			where: "state = 'held'::text",
			ordinal: "tenth",
			migration: HELD_MIGRATION,
		},
	] as const)(
		"the instances table after setup: its $what index dropped, it alone named, its columns and condition as the catalog prints them; made again with every row, named with what stands; made by the generated project's $ordinal engine migration, passes",
		async ({ index, columns, where, migration }) => {
			await withTestDatabase(async (url) => {
				const instances = [requiredTables.instances];
				const missing: MissingPiece = {
					table: "instances",
					index,
					expected: `(${columns}) where ${where}`,
				};
				expect(await verified(url, { setup: true }, instances)).toEqual([]);
				expect(
					await verified(
						url,
						{ setup: false, statements: `DROP INDEX ${index}` },
						instances,
					),
				).toEqual([missing]);
				expect(
					await verified(
						url,
						{
							setup: false,
							statements: `CREATE INDEX ${index} ON instances (${columns})`,
						},
						instances,
					),
				).toEqual([{ ...missing, found: `(${columns})` }]);
				expect(
					await verified(
						url,
						{
							setup: false,
							statements: `DROP INDEX ${index};\n${migration}`,
						},
						instances,
					),
				).toEqual([]);
			});
		},
	);

	test("an instances table made before its version, holding rows: the column alone named; setup, and the generated project's twelfth engine migration, each fill every row from its journal's first fact, and pass; a start stating none is refused, nothing written", async () => {
		await withTestDatabase(async (url) => {
			const instances = [requiredTables.instances];
			const fill = async (statements?: string) => {
				expect(
					await verified(
						url,
						{
							setup: false,
							statements: "ALTER TABLE instances DROP COLUMN version",
						},
						instances,
					),
				).toEqual([
					{ table: "instances", column: "version", expected: "text" },
				]);
				expect(
					await verified(
						url,
						statements === undefined
							? { setup: true }
							: { setup: false, statements },
						instances,
					),
				).toEqual([]);
				const read = await withStore(url, (store) => store.rows(ids));
				return Exit.isSuccess(read)
					? read.value.map(({ id, version }) => [id, version])
					: read.cause;
			};
			const ids = ["A.one:1", "A.one:1#2"];
			const started = { type: "flow_started", flow: "A.one", input: null };
			await withStore(url, (store) =>
				store.setup.pipe(
					Effect.andThen(
						store.append([
							{
								entityId: ids[0] as string,
								facts: [{ ...started, version: "1" }],
							},
							{
								entityId: ids[1] as string,
								facts: [{ ...started, version: "2" }, { type: "noted" }],
							},
						]),
					),
				),
			);
			const versions = [
				["A.one:1", "1"],
				["A.one:1#2", "2"],
			];
			expect(await fill()).toEqual(versions);
			expect(await fill(INSTANCE_VERSION_MIGRATION)).toEqual(versions);
			const raw = "A.one:raw";
			const refused = await withStore(url, (store) =>
				Effect.gen(function* () {
					const exit = yield* Effect.exit(
						store.append([{ entityId: raw, facts: [started] }]),
					);
					expect(yield* store.load(raw)).toEqual([]);
					return exit;
				}),
			);
			expect(Exit.isSuccess(refused) && String(refused.value)).toContain(
				`the flow_started on "${raw}" is none a start writes: it states no version`,
			);
		});
	});

	test("a database made by Prisma's migration SQL, the version migration, the signal indexes' migration, the sender's and the erasure's: passes, the unique found as its unique index, each expression and condition as the catalog prints it", async () => {
		await withTestDatabase(async (url) => {
			expect(
				await verified(url, {
					setup: false,
					statements: `${PRISMA_MIGRATION}\n${VERSION_MIGRATION}\n${SIGNAL_MIGRATION}\n${FROM_MIGRATION}\n${ERASED_MIGRATION}`,
				}),
			).toEqual([]);
		});
	});

	test("a database made by the first migration alone: version, tx, form 3's indexes, form 4's and erased_at named", async () => {
		await withTestDatabase(async (url) => {
			expect(
				await verified(url, { setup: false, statements: PRISMA_MIGRATION }),
			).toEqual([
				{ table: "facts", column: "version", expected: "integer" },
				{ table: "facts", column: "tx", expected: "bigint" },
				{
					table: "facts",
					column: "erased_at",
					expected: "timestamp with time zone",
				},
				SIGNAL_KEY,
				SIGNAL_NAME,
				{ table: "facts", index: "facts_feed", expected: "(kind, tx, id)" },
				MESSAGE_FROM,
			]);
		});
	});
});
