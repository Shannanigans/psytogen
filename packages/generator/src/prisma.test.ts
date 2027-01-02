import {
	addColumn,
	ddl,
	derivedTable,
	formOf,
	requiredTables,
} from "@psytogen/flow/schema";
import { describe, expect, test } from "vitest";
import {
	engineModels,
	fieldName,
	laterMigrations,
	migrationSql,
	migrationStamp,
	modelName,
	prismaModel,
	readModelMigration,
	readModelModel,
	readModelTable,
} from "./prisma.js";

describe("the Prisma renderer", () => {
	test("the facts model, whole: camelCase fields mapped to their columns, the serial key, timestamptz, the named unique and index, @@map", () => {
		expect(prismaModel("Fact", requiredTables.facts)).toEqual([
			"model Fact {",
			"  id         BigInt    @id @default(autoincrement())",
			'  entityId   String    @map("entity_id")',
			"  seq        Int",
			"  kind       String",
			"  payload    Json",
			'  recordedAt DateTime  @default(now()) @map("recorded_at") @db.Timestamptz',
			"  version    Int       @default(1)",
			'  tx         BigInt    @default(dbgenerated("((pg_current_xact_id())::text)::bigint"))',
			'  erasedAt   DateTime? @map("erased_at") @db.Timestamptz',
			"",
			'  @@unique([entityId, seq], map: "facts_entity_id_seq_key")',
			'  @@index([kind, entityId], map: "facts_kind_entity")',
			'  @@index([kind, tx, id], map: "facts_feed")',
			'  @@map("facts")',
			"}",
		]);
	});

	test("what `psytogen new` writes at // psytogen:models for the facts table: four comment lines, the model, one empty line", () => {
		const lines = engineModels([requiredTables.facts]);
		expect(lines.slice(0, 4)).toEqual([
			"// The facts table @psytogen/flow requires (its `requiredTables`), rendered by",
			"// `psytogen new`: every fact of every entity, append-only. Add to it if you",
			"// must; never drop or change what is here: `psytogen check` compares this",
			"// model with the engine's shape, and the worker verifies the table at start.",
		]);
		expect(lines.slice(4, -1)).toEqual(
			prismaModel("Fact", requiredTables.facts),
		);
		expect(lines.at(-1)).toBe("");
		expect(lines).toHaveLength(4 + 16 + 1);
	});

	test("a table's model drops a plain plural's s and keeps any other name whole, never mangled", () => {
		expect(
			[
				"facts",
				"instances",
				"order_totals",
				"seam",
				"status",
				"address",
				"inboxes",
				"entries",
			].map(modelName),
		).toEqual([
			"Fact",
			"Instance",
			"OrderTotal",
			"Seam",
			"Status",
			"Address",
			"Inboxes",
			"Entries",
		]);
	});

	test("the first migration is ddl's two statements of the shape's first form, each ended by ;, joined by a blank line: the bytes it was before version", () => {
		const statements = ddl(formOf(requiredTables.facts, 1));
		expect(statements).toHaveLength(2);
		const [table, index] = statements;
		expect(table).not.toContain("version");
		expect(migrationSql([formOf(requiredTables.facts, 1)])).toBe(
			`-- The tables @psytogen/flow requires, as its own setup creates them (\`ddl\`).\n${table};\n\n${index};\n`,
		);
	});

	test("the later migrations are eleven: 00000000000002_version, adding the column form 2 added, form 3's, the column and the four indexes it added, form 4's, the sender's index, form 6's, the open rows' index, form 8's, the children's index, form 10's, the held rows' index, form 11's, the open requests' table whole, form 12's, an instance's version filled from its journal, form 13's, the ends from outside brought to `ended`, then the two indexes of the ended rows and the drop of forms 7's and 9's, which no migration makes, and form 14's, when a fact was erased, whose data each stream holds and the marks its kinds were read by, those Prisma cannot state with them, and form 15's, the costs of model calls by the hour filled from the journals, exactly", () => {
		const version = requiredTables.facts.columns.find(
			(column) => column.name === "version",
		);
		expect(version?.added).toBe(2);
		expect(laterMigrations(Object.values(requiredTables))).toEqual([
			[
				"backend/prisma/migrations/00000000000002_version/migration.sql",
				"-- The columns @psytogen/flow's shape added in its form 2, as its own setup adds them (`ddl`).\nALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;\n",
			],
			[
				"backend/prisma/migrations/00000000000003_tx_facts_message_key_facts_message_name_facts_feed_instances_thread/migration.sql",
				"-- The columns and indexes @psytogen/flow's shape added in its form 3, as its own setup adds them (`ddl`).\nALTER TABLE facts ADD COLUMN IF NOT EXISTS tx bigint NOT NULL DEFAULT ((pg_current_xact_id())::text)::bigint;\n\nCREATE INDEX IF NOT EXISTS facts_message_key ON facts (entity_id, (payload ->> 'key'::text)) WHERE kind = 'message_received'::text AND payload ? 'key'::text;\n\nCREATE INDEX IF NOT EXISTS facts_message_name ON facts (entity_id, (payload ->> 'name'::text), seq) WHERE kind = 'message_received'::text;\n\nCREATE INDEX IF NOT EXISTS facts_feed ON facts (kind, tx, id);\n\nCREATE INDEX IF NOT EXISTS instances_thread ON instances (thread, segment);\n",
			],
			[
				"backend/prisma/migrations/00000000000004_facts_message_from/migration.sql",
				"-- The indexes @psytogen/flow's shape added in its form 4, as its own setup adds them (`ddl`).\nCREATE INDEX IF NOT EXISTS facts_message_from ON facts (entity_id, (payload ->> 'from'::text), recorded_at) WHERE kind = 'message_received'::text AND (payload ->> 'name'::text) = 'message'::text;\n",
			],
			[
				"backend/prisma/migrations/00000000000006_instances_open/migration.sql",
				"-- The indexes @psytogen/flow's shape added in its form 6, as its own setup adds them (`ddl`).\nCREATE INDEX IF NOT EXISTS instances_open ON instances (state, COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE \"C\") WHERE state = ANY (ARRAY['open'::text, 'running'::text, 'retrying'::text, 'waiting'::text, 'failing'::text, 'held'::text]);\n",
			],
			[
				"backend/prisma/migrations/00000000000008_instances_parent/migration.sql",
				"-- The indexes @psytogen/flow's shape added in its form 8, as its own setup adds them (`ddl`).\nCREATE INDEX IF NOT EXISTS instances_parent ON instances (parent, started_at, id COLLATE \"C\") WHERE parent IS NOT NULL AND state <> 'closed'::text;\n",
			],
			[
				"backend/prisma/migrations/00000000000010_instances_held/migration.sql",
				"-- The indexes @psytogen/flow's shape added in its form 10, as its own setup adds them (`ddl`).\nCREATE INDEX IF NOT EXISTS instances_held ON instances ((fold #>> '{now,hold,payload,reason}'::text[]), COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE \"C\") WHERE state = 'held'::text;\n",
			],
			[
				"backend/prisma/migrations/00000000000011_open_requests/migration.sql",
				"-- The tables @psytogen/flow's shape added in its form 11, as its own setup adds them (`ddl`).\nCREATE TABLE IF NOT EXISTS open_requests (\n\taddress text NOT NULL,\n\topened bigint NOT NULL,\n\tPRIMARY KEY (address, opened)\n);\n\nCREATE INDEX IF NOT EXISTS open_requests_opened ON open_requests (opened);\n",
			],
			[
				"backend/prisma/migrations/00000000000012_instances_version/migration.sql",
				"-- The columns @psytogen/flow's shape added in its form 12, as its own setup adds them (`ddl`), and fills them: once it has run, a process on the package before it adds no row there.\nALTER TABLE instances ADD COLUMN IF NOT EXISTS version text;\n\nUPDATE instances SET version = (SELECT payload ->> 'version' FROM facts WHERE entity_id = instances.id AND seq = 1) WHERE version IS NULL;\n\nALTER TABLE instances ALTER COLUMN version SET NOT NULL;\n",
			],
			[
				"backend/prisma/migrations/00000000000013_instances_over_instances_flow_over/migration.sql",
				"-- The indexes @psytogen/flow's shape added in its form 13, as its own setup adds them (`ddl`), and the indexes it dropped there, the rows there brought to it first: stop every process on the package before it, since one still running writes its rows as before.\nUPDATE instances SET state = 'ended', fold = jsonb_set(fold, '{now,how}', '\"ended\"') WHERE state = 'failed' AND (SELECT payload ? 'reason' FROM facts WHERE entity_id = instances.id AND seq = (instances.fold #>> '{now,end,seq}'::text[])::integer) AND to_regclass(quote_ident(current_schema()) || '.instances_over') IS NULL;\n\nCREATE INDEX IF NOT EXISTS instances_over ON instances (state, (fold #> '{now,end,at}'::text[]), id COLLATE \"C\") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text]);\n\nDROP INDEX IF EXISTS instances_ended, instances_failed;\n\nCREATE INDEX IF NOT EXISTS instances_flow_over ON instances (flow, state, (fold #> '{now,end,at}'::text[]), id COLLATE \"C\") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text]);\n\nDROP INDEX IF EXISTS instances_flow_ended;\n",
			],
			[
				"backend/prisma/migrations/00000000000014_erased_at_person_streams_person_marks/migration.sql",
				"-- The columns and tables @psytogen/flow's shape added in its form 14, as its own setup adds them (`ddl`).\nALTER TABLE facts ADD COLUMN IF NOT EXISTS erased_at timestamptz;\n\nCREATE TABLE IF NOT EXISTS person_streams (\n\tentity_id text NOT NULL,\n\tperson text NOT NULL,\n\tholds boolean NOT NULL,\n\tPRIMARY KEY (entity_id, person)\n);\n\nCREATE INDEX IF NOT EXISTS person_streams_person ON person_streams (person, entity_id);\n\nCREATE TABLE IF NOT EXISTS person_marks (\n\tkind text PRIMARY KEY,\n\tmarks text NOT NULL\n);\n",
			],
			[
				"backend/prisma/migrations/00000000000015_model_costs/migration.sql",
				`-- The tables @psytogen/flow's shape added in its form 15, as its own setup adds them (\`ddl\`), filled from the facts there: once every process on the package before it has stopped, \`psytogen refold --apply\` counts what one recorded after this ran.\nCREATE TABLE IF NOT EXISTS model_costs (\n\thour timestamptz NOT NULL,\n\tcaller text NOT NULL,\n\tname text NOT NULL,\n\tmodel text NOT NULL,\n\trewound boolean NOT NULL,\n\tcalls bigint NOT NULL,\n\tunpriced bigint NOT NULL,\n\tcredits numeric NOT NULL,\n\tinput numeric NOT NULL,\n\toutput numeric NOT NULL,\n\tPRIMARY KEY (hour, caller, name, model, rewound)\n);\n\n${requiredTables.modelCosts.fill};\n`,
			],
		]);
		expect(
			prismaModel("Fact", requiredTables.facts).filter((line) =>
				line.includes("@@index"),
			),
		).toEqual([
			'  @@index([kind, entityId], map: "facts_kind_entity")',
			'  @@index([kind, tx, id], map: "facts_feed")',
		]);
		expect(version && `${addColumn(requiredTables.facts, version)};`).toBe(
			"ALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;",
		);
		expect(laterMigrations([formOf(requiredTables.facts, 1)])).toEqual([]);
	});

	test("a derived table renders its key and its cursor and no block attribute but @@map; a field's name is its column's in camelCase", () => {
		expect(prismaModel("Totals", derivedTable("totals"))).toEqual([
			"model Totals {",
			"  id  String @id",
			"  seq Int",
			"",
			'  @@map("totals")',
			"}",
		]);
		expect(fieldName("entity_id")).toBe("entityId");
		expect(fieldName("recorded_at")).toBe("recordedAt");
		expect(fieldName("seq")).toBe("seq");
	});

	test("a read model's table is the derived table and state; its model as prisma format prints it, one empty line after", () => {
		expect(
			readModelTable("totals").columns.map((column) => [
				column.name,
				column.type,
				column.nullable,
			]),
		).toEqual([
			["id", "text", false],
			["seq", "integer", false],
			["state", "jsonb", false],
		]);
		expect(readModelTable("totals").primaryKey).toEqual(["id"]);
		expect(readModelModel("Totals", "totals")).toEqual([
			"model Totals {",
			"  id    String @id",
			"  seq   Int",
			"  state Json",
			"",
			'  @@map("totals")',
			"}",
			"",
		]);
	});

	test("a read model's migration is Prisma's CreateTable; a table of 58, add read-model's longest, keeps its key's name whole within 63", () => {
		expect(readModelMigration("totals")).toBe(
			'-- CreateTable\nCREATE TABLE "totals" (\n    "id" TEXT NOT NULL,\n    "seq" INTEGER NOT NULL,\n    "state" JSONB NOT NULL,\n\n    CONSTRAINT "totals_pkey" PRIMARY KEY ("id")\n);\n',
		);
		const long = "t".repeat(58);
		expect(`${long}_pkey`).toHaveLength(63);
		expect(readModelMigration(long)).toContain(
			`CONSTRAINT "${long}_pkey" PRIMARY KEY ("id")`,
		);
	});

	test("a migration's stamp is the UTC time as YYYYMMDDHHMMSS, as prisma migrate dev names one", () => {
		expect(migrationStamp(new Date("2026-11-04T12:00:00Z"))).toBe(
			"20261104120000",
		);
		expect(migrationStamp(new Date("2026-01-02T03:04:05.678+01:00"))).toBe(
			"20260102020405",
		);
	});
});
