import type { PostgresStore } from "@psytogen/flow";
import { OUTLINE_FORM, type Outline } from "@psytogen/mapper";
import { Effect } from "effect";

/** A row holding an outline was `done` once, whatever state stands on it now. */
export const outlineBefore = (sql: PostgresStore["sql"]) =>
	Effect.gen(function* () {
		const made = yield* sql`SELECT FROM pg_attribute WHERE attname = 'outline'
			AND attrelid = to_regclass('psytogen_deploy.deploys')`;
		if (made.length === 0) return undefined;
		const [last] = yield* sql<{ readonly outline: Outline | null }>`
			SELECT outline FROM psytogen_deploy.deploys
			WHERE state = 'done' OR outline IS NOT NULL
			ORDER BY began DESC LIMIT 1`;
		return last?.outline?.form === OUTLINE_FORM ? last.outline : undefined;
	});
