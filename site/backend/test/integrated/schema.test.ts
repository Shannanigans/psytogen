import { postgresStore, SchemaMismatch } from "@psytogen/flow";
import { required } from "@psytogen/runtime";
import { Effect } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { mismatchLines } from "../../src/providers/offers/offers.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { withTestDatabase } from "../database.ts";

const verified = (url: string) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				return yield* store.verify(required(registrations)).pipe(
					Effect.as(undefined),
					Effect.catchTag("SchemaMismatch", (mismatch) =>
						Effect.succeed(mismatch),
					),
				);
			}),
		),
	);

describe("the schema the project owns", () => {
	test("a database the migrations made passes the worker's check", async () => {
		await withTestDatabase(async (url) => {
			expect(await verified(url)).toBeUndefined();
		});
	});

	test("with seq dropped by hand the check fails, its lines naming each piece and db:deploy", async () => {
		await withTestDatabase(async (url) => {
			const client = new pg.Client({ connectionString: url });
			await client.connect();
			try {
				await client.query("ALTER TABLE facts DROP COLUMN seq");
			} finally {
				await client.end();
			}
			const mismatch = await verified(url);
			expect(mismatch).toBeInstanceOf(SchemaMismatch);
			expect(mismatchLines(mismatch as SchemaMismatch)).toEqual([
				"database: facts.seq: integer expected, none found",
				"database: facts unique facts_entity_id_seq_key: (entity_id, seq) unique expected, none found",
				"database: facts index facts_message_name: (entity_id, (payload ->> 'name'::text), seq) where kind = 'message_received'::text expected, none found",
				"database: run pnpm --filter ./backend db:deploy; a piece a migration removed is restored in backend/prisma/schema.prisma first (pnpm db:migrate); then start the server again",
			]);
		});
	});
});
