import type { Fact, Store } from "@psytogen/flow";
import { Effect } from "effect";
import { type Purge, purgePaths } from "../../providers/purge/purge.ts";

export function pathsOf(_fact: Fact): string[] {
	return [];
}

export function purgedAfter(
	store: Store,
	purge: Purge,
	paths: (fact: Fact) => readonly string[] = pathsOf,
): Store {
	return {
		...store,
		append: (writes, options) =>
			store
				.append(writes, options)
				.pipe(
					Effect.tap((facts) =>
						Effect.promise(() => purgePaths(purge, facts.flatMap(paths))),
					),
				),
	};
}
