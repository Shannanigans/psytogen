import {
	type InstanceRead,
	type PostgresStore,
	type StatePageQuery,
	type StoreError,
	statePage,
} from "@psytogen/flow";
import { Effect } from "effect";
import { oneLine } from "./text.js";

export const ROWS_PAGE = 100;

export const eachOpenRow = <E>(
	store: PostgresStore,
	query: Pick<StatePageQuery, "state" | "flow">,
	one: (row: InstanceRead) => Effect.Effect<void, E>,
): Effect.Effect<void, E | StoreError> =>
	Effect.gen(function* () {
		let before: InstanceRead | undefined;
		for (;;) {
			const page = yield* statePage(store, {
				...query,
				before,
				limit: ROWS_PAGE,
			});
			for (const row of page) yield* one(row);
			if (page.length < ROWS_PAGE) return;
			before = page.at(-1);
		}
	});

export const failedNamed = (
	count: number,
	newest: ReadonlyArray<string>,
): string =>
	[
		oneLine(newest.join(", ")),
		...(count > newest.length
			? [
					`and ${count - newest.length} more, on the Instances screen of psytogen view`,
				]
			: []),
	].join(" ");
