import { randomUUID } from "node:crypto";
import { postgresStore } from "@psytogen/flow";
import { databasePause, deployCommand } from "@psytogen/runtime";
import { Effect, Redacted } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { store } from "../../src/modules/Backup/adapters/backup/store/index.ts";
import { putInPlace } from "../../src/modules/Backup/beside.ts";
import { asked, given } from "../copied.ts";

const MIGRATIONS = new URL("../../prisma/migrations/", import.meta.url);

const heldBy = async (url: string) => {
	const tables = await asked<{ name: string }>(
		url,
		"SELECT format('%I', relname) AS name FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace ORDER BY 1",
	);
	const rows = await Promise.all(
		tables.map(async ({ name }) => [
			name,
			await asked(url, `SELECT t::text FROM ${name} t ORDER BY 1`),
		]),
	);
	return {
		rows,
		sequences: await asked(
			url,
			"SELECT sequencename, last_value::text FROM pg_sequences ORDER BY 1",
		),
		indexes: await asked(
			url,
			"SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
		),
		constraints: await asked(
			url,
			"SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
		),
	};
};

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

test("a restore gives every row, sequence, index and constraint back, a column's type changed by hand too, in the place of what was there since, and a deploy after it pauses the server", () =>
	given(async (url) => {
		const person = randomUUID();
		await asked(
			url,
			`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
			VALUES ('${person}', E'a "quoted", {name}\\n\\u2028 NULL', '${person}@example.com', true, now(), now());
			INSERT INTO facts (entity_id, seq, kind, payload, recorded_at)
			SELECT 'backup/' || n, 1, 'noted', jsonb_build_object('n', n, 'none', NULL, 'text', E'\\\\ "'), now() FROM generate_series(1, 1201) n;
			CREATE TABLE by_hand (at timestamptz, exact float8, bytes bytea, words text[], nothing jsonb);
			INSERT INTO by_hand VALUES ('infinity', 0.1::float8 + 0.2, '\\x00ff', '{a,NULL,"NULL",""}', 'null'), (NULL, 'NaN', '', '{}', NULL);
			INSERT INTO by_hand (bytes) SELECT decode(repeat('00ff', 1500000), 'hex') FROM generate_series(1, 5);
			ALTER TABLE "user" ALTER COLUMN name TYPE varchar(200)`,
		);
		const before = await heldBy(url);
		const step = [
			process.execPath,
			"--input-type=module",
			"-e",
			`import { deployCommand } from "${import.meta.resolve("@psytogen/runtime")}"; process.exit(await deployCommand(["pause"], process.env.DATABASE_URL, new URL("file:///")))`,
		];
		expect(await deployCommand(["run", ...step], url, MIGRATIONS)).toBe(0);
		const adapter = store.make();
		const { id } = await Effect.runPromise(
			adapter.take(new Date(Date.now() + 3_600_000)),
		);
		await asked(url, "TRUNCATE facts; DROP TABLE by_hand");
		const told = vi.spyOn(console, "error").mockReturnValue();
		const restored = await Effect.runPromise(adapter.restore(id));
		expect(told.mock.calls.join()).toContain(
			'no migration makes public."user".name, public.by_hand as',
		);
		if (!("beside" in restored)) throw new Error("not beside");
		const { before: kept, left } = await putInPlace(
			Redacted.make(url),
			restored.beside,
		);
		expect(left).toEqual([kept]);
		expect(await heldBy(url)).toEqual(before);
		const paused = () =>
			Effect.runPromise(
				Effect.scoped(
					Effect.flatMap(postgresStore(url), ({ sql }) =>
						databasePause(sql, MIGRATIONS).ask(undefined),
					),
				),
			);
		expect(await paused()).toBeUndefined();
		expect(await deployCommand(["run", ...step], url, MIGRATIONS)).toBe(0);
		expect(await paused()).toBeDefined();
	}));
