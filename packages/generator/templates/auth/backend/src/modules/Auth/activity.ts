import {
	type JournalStore,
	query,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { Effect } from "effect";
import { dayOf } from "./day.ts";

export const activeToday = repository(
	(id: string): Effect.Effect<void, never, Writes> => {
		const day = dayOf(new Date());
		return stageStatement(
			(sql) => sql`
				UPDATE "user" SET "lastActive" = ${day}::date
				WHERE id = (
					SELECT id FROM "user"
					WHERE id = ${id} AND "lastActive" < ${day}::date
					FOR NO KEY UPDATE SKIP LOCKED
				)`,
			{},
			// Without it two first requests of an admin at once each hold the row shared, and both skip it.
			{ caller: true },
		);
	},
);

export const stillQuiet = (
	id: string,
	day: string,
): Effect.Effect<boolean, never, JournalStore> =>
	Effect.map(
		query(
			(sql) =>
				sql`SELECT 1 FROM "user" WHERE id = ${id} AND "lastActive" < ${day}::date`,
		),
		(rows) => rows.length > 0,
	);

export const isQuiet = repository((id: string, day: string) =>
	stillQuiet(id, day),
);

export type Quiet = {
	readonly id: string;
	readonly lastActive: string;
};

export type QuietPage = {
	readonly items: readonly Quiet[];
	readonly next?: Quiet;
};

export const quietSince = repository(
	(
		day: string,
		page: { readonly after?: Quiet | undefined; readonly limit: number },
	): Effect.Effect<QuietPage, never, JournalStore> =>
		Effect.gen(function* () {
			const { after, limit } = page;
			const items = yield* query((sql) =>
				after === undefined
					? sql<Quiet>`
						SELECT id, "lastActive"::text AS "lastActive" FROM "user"
						WHERE "lastActive" < ${day}::date
						ORDER BY "user"."lastActive", id LIMIT ${limit}`
					: sql<Quiet>`
						SELECT id, "lastActive"::text AS "lastActive" FROM "user"
						WHERE "lastActive" < ${day}::date
							AND ("lastActive", id) > (${after.lastActive}::date, ${after.id})
						ORDER BY "user"."lastActive", id LIMIT ${limit}`,
			);
			const last = items.at(-1);
			return last !== undefined && items.length === limit
				? { items, next: last }
				: { items };
		}),
);
