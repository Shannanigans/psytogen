import { type JournalStore, query, repository } from "@psytogen/flow";
import { Effect } from "effect";
import { nextOf, type Page, type Paged } from "../Journal/page.ts";

export interface Listed {
	readonly id: string;
	readonly role: string | null;
	readonly joined: string;
}

type Row = {
	readonly id: string;
	readonly role: string | null;
	readonly createdAt: Date;
};

export const usersPage = repository(
	(page: Page): Effect.Effect<Paged<Listed> | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const { before } = page;
			const rows = yield* query((sql) =>
				before === undefined
					? sql<Row>`
						SELECT id, role, "createdAt" FROM "user"
						ORDER BY "createdAt" DESC, id DESC LIMIT ${page.limit}`
					: sql<Row>`
						SELECT id, role, "createdAt" FROM "user"
						WHERE ("createdAt", id) < (
							SELECT "createdAt", id FROM "user" WHERE id = ${before}
						)
						ORDER BY "createdAt" DESC, id DESC LIMIT ${page.limit}`,
			);
			if (rows.length === 0 && before !== undefined) {
				const named = yield* query(
					(sql) => sql`SELECT id FROM "user" WHERE id = ${before}`,
				);
				if (named.length === 0) return undefined;
			}
			return {
				items: rows.map(({ id, role, createdAt }) => ({
					id,
					role,
					joined: createdAt.toISOString(),
				})),
				...nextOf(rows, page.limit),
			};
		}),
);
