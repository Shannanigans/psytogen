import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];
type Store = {
	sql: Sql;
	append: (writes: unknown[], options?: { inline?: unknown[] }) => unknown;
};
type Projecting = { inline: readonly ((sql: Sql) => unknown)[] };

export function projected(
	store: Store,
	registrations: readonly Projecting[],
): Store {
	const inline = registrations.flatMap((each) =>
		each.inline.map((project) => project(store.sql)),
	);
	return {
		...store,
		append: (writes, options) =>
			store.append(writes, {
				...options,
				inline: [...inline, ...(options?.inline ?? [])],
			}),
	};
}
