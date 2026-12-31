import { type Calling, postgresStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { expect, test } from "vitest";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { LIST_USERS_REFUSED } from "../../src/modules/Auth/rule.ts";
import { users } from "../../src/modules/Auth/services/users.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { endPool, withTestDatabase } from "../database.ts";

const ran = (
	connectionString: string,
	input: { before?: string; limit?: number },
	calling: Calling,
) =>
	Effect.scoped(
		Effect.flatMap(
			postgresStore(connectionString, { callerStatement }),
			(store) => runService(users, input, calling, store),
		),
	);

const asked = (...args: Parameters<typeof ran>) =>
	Effect.runPromise(ran(...args));

const refused = (...args: Parameters<typeof ran>) =>
	Effect.runPromise(Effect.flip(ran(...args)));

test("an admin reads the users newest joined first, a page after the next of the one before, each its id, role and when they joined and nothing else; a cursor naming no user refused; anyone else is refused in one set of words", async () => {
	await withTestDatabase(async (connectionString) => {
		const pool = new pg.Pool({ connectionString });
		try {
			for (const [id, role, at] of [
				["ada", ADMIN, "2026-01-01T00:00:00.000Z"],
				["bob", null, "2026-01-02T00:00:00.000Z"],
				["cy", null, "2026-01-03T00:00:00.000Z"],
				["dee", null, "2026-01-03T00:00:00.000Z"],
			] as const) {
				await pool.query(
					`INSERT INTO "user" (id, name, email, role, image, "createdAt", "updatedAt") VALUES ($1, $1, $1 || '@example.com', $2, 'an image', $3, now())`,
					[id, role, at],
				);
			}
			const admin: Calling = {
				source: "command",
				user: { id: "ada", role: ADMIN },
			};
			expect(await asked(connectionString, { limit: 2 }, admin)).toEqual({
				items: [
					{ id: "dee", role: null, joined: "2026-01-03T00:00:00.000Z" },
					{ id: "cy", role: null, joined: "2026-01-03T00:00:00.000Z" },
				],
				next: "cy",
			});
			expect(
				await asked(connectionString, { before: "cy", limit: 2 }, admin),
			).toEqual({
				items: [
					{ id: "bob", role: null, joined: "2026-01-02T00:00:00.000Z" },
					{ id: "ada", role: ADMIN, joined: "2026-01-01T00:00:00.000Z" },
				],
				next: "ada",
			});
			expect(
				await asked(connectionString, { before: "ada", limit: 2 }, admin),
			).toEqual({ items: [] });
			expect(
				await refused(connectionString, { before: "gone" }, admin),
			).toMatchObject({ kind: "not found" });
			for (const user of [undefined, { id: "bob", role: null }]) {
				expect(
					await refused(connectionString, {}, { source: "agent", user }),
				).toMatchObject(LIST_USERS_REFUSED);
			}
		} finally {
			await endPool(pool);
		}
	});
});
