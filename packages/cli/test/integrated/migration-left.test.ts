import { createHash } from "node:crypto";
import { postgresStore } from "@psytogen/flow";
import { framedMigration, migrationForm } from "@psytogen/mapper";
import { Effect, Fiber } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { migrationLeft } from "../../src/gateways/migrationLeft.js";

const RECORDS = `CREATE TABLE _prisma_migrations (
	id text PRIMARY KEY DEFAULT gen_random_uuid(), checksum text NOT NULL,
	finished_at timestamptz, migration_name text NOT NULL, logs text,
	rolled_back_at timestamptz, started_at timestamptz NOT NULL DEFAULT now(),
	applied_steps_count int NOT NULL DEFAULT 0)`;

test("what is left of a migration is read from its record alone: all where its answer was lost, nothing where it failed, not yet while it is at work, and one marked before it began makes nothing", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { sql } = yield* postgresStore(url);
					const migration = (name: string, text: string) => ({
						name,
						sql: framedMigration(name, text),
					});
					const begun = ({ name, sql: text }: { name: string; sql: string }) =>
						sql`INSERT INTO _prisma_migrations (migration_name, checksum) VALUES
							(${name}, ${createHash("sha256").update(text).digest("hex")})`;
					const sent = (text: string) => {
						const form = migrationForm(text);
						if (form.form === "loose") throw new Error(form.form);
						return sql.withTransaction(
							Effect.forEach(form.within, (each) => sql.unsafe(each.text)),
						);
					};
					const made = (name: string) =>
						Effect.map(
							sql`SELECT FROM pg_class WHERE relname = ${name}`,
							({ length }) => length === 1,
						);
					const left = (each: { name: string; sql: string }, ms = 5_000) =>
						migrationLeft(url, each, ms);

					yield* sent(migration("0_shadow", "CREATE TABLE shadow ();").sql);
					expect(yield* made("shadow")).toBe(true);
					yield* sql.unsafe(RECORDS);

					const whole = migration("1_whole", "CREATE TABLE whole ();");
					yield* begun(whole);
					expect(yield* left(whole)).toBe("nothing");
					yield* sent(whole.sql);
					expect(yield* left(whole)).toBe("all");

					const failing = migration(
						"2_failing",
						"CREATE TABLE failing ();\n\nALTER TABLE nowhere ADD n int;",
					);
					yield* begun(failing);
					yield* Effect.flip(sent(failing.sql));
					expect(yield* left(failing)).toBe("nothing");
					expect(yield* made("failing")).toBe(false);
					expect(yield* left({ ...failing, sql: whole.sql })).toBe(
						"another text",
					);

					const slow = migration(
						"3_slow",
						"CREATE TABLE slow ();\n\nSELECT pg_sleep(1.5);",
					);
					yield* begun(slow);
					const atWork = yield* Effect.forkChild(sent(slow.sql));
					yield* Effect.sleep(500);
					expect(yield* left(slow, 200)).toBe("at work");
					expect(yield* left(slow)).toBe("all");
					yield* Fiber.join(atWork);

					const earlier = {
						name: "4_earlier",
						sql: "BEGIN;\n\nSELECT 1;\n\nCOMMIT;\n",
					};
					yield* begun(earlier);
					expect(yield* left(earlier)).toBe("not known");

					const late = migration("5_late", "CREATE TABLE late ();");
					yield* begun(late);
					yield* sql`UPDATE _prisma_migrations SET rolled_back_at = now()
						WHERE migration_name = ${late.name}`;
					yield* Effect.flip(sent(late.sql));
					expect(yield* made("late")).toBe(false);
				}),
			),
		),
	);
});
