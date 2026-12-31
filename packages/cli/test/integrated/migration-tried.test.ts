import { postgresStore } from "@psytogen/flow";
import { migrationForm } from "@psytogen/mapper";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { migrationTried } from "../../src/gateways/migrationTried.js";

test("a failed migration tried again says what Postgres does, at a statement or at its COMMIT, leaves nothing, where it goes through too, and is ended at its time", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { sql } = yield* postgresStore(url);
					const triedFor = (ms: number, ...statements: string[]) =>
						Effect.gen(function* () {
							const form = migrationForm(
								`BEGIN;\n${statements.join(";\n")};\nCOMMIT;`,
							);
							if (form.form === "loose") throw new Error(form.form);
							const answer = yield* migrationTried(url, form.within, ms);
							const made = yield* sql`SELECT relname FROM pg_class
								WHERE relnamespace = 'public'::regnamespace AND relname IN ('a', 'b')`;
							expect(made).toEqual([]);
							return answer;
						});
					const tried = (...statements: string[]) =>
						triedFor(30_000, ...statements);
					const a = "CREATE TABLE a (n text)";
					expect(yield* tried(a, "ALTER TABLE nowhere ADD n text")).toEqual({
						why: 'relation "nowhere" does not exist (42P01)',
						statement: "ALTER TABLE nowhere ADD n text",
						at: 2,
						of: 3,
					});
					const typed = yield* tried(
						a,
						"INSERT INTO a VALUES ('ada')",
						"ALTER TABLE a ALTER n TYPE integer USING n::integer",
					);
					expect(typed).toMatchObject({ at: 3 });
					expect(JSON.stringify(typed)).not.toContain("ada");
					expect(
						yield* tried(
							"CREATE TABLE a (n int PRIMARY KEY)",
							"CREATE TABLE b (n int REFERENCES a DEFERRABLE INITIALLY DEFERRED)",
							"INSERT INTO b VALUES (1)",
						),
					).toMatchObject({ at: 4, of: 4 });
					expect(
						yield* tried(a, "CREATE INDEX CONCURRENTLY b ON a (n)"),
					).toMatchObject({ why: expect.stringMatching(/25001/), at: 2 });
					expect(yield* tried(a, "INSERT INTO a VALUES ('x')")).toBe(
						"went through",
					);
					expect(yield* triedFor(200, a, "SELECT pg_sleep(20)")).toEqual({
						within: 200,
					});
					yield* sql`CREATE SEQUENCE s START 7`;
					expect(
						yield* tried(a, "DO $$ BEGIN PERFORM setval('s', 1); END $$"),
					).toEqual({ outside: "setval" });
					expect(yield* sql`SELECT last_value::int AS at FROM s`).toEqual([
						{ at: 7 },
					]);
					expect(
						yield* migrationTried(
							url,
							[{ text: `${a}; COMMIT`, words: "" }],
							30_000,
						),
					).toMatchObject({ why: expect.stringMatching(/42601/) });
					expect(yield* sql`SELECT FROM pg_class WHERE relname = 'a'`).toEqual(
						[],
					);
				}),
			),
		),
	);
});
