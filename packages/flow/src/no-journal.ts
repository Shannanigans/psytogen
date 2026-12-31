import { Effect, Stream } from "effect";
import { type Store, StoreError } from "./store.js";

const refused = (what: string) =>
	Effect.fail(
		new StoreError({
			cause: new Error(
				`no journal: ${what}, and this project keeps no journal; next: reach the system that keeps it through a gateway, or give the project a journal`,
			),
		}),
	);

export const noJournal: Store = {
	setup: Effect.void,
	verify: () => Effect.void,
	append: (writes, options) =>
		writes.length === 0 && (options?.statements ?? []).length === 0
			? Effect.succeed([])
			: refused(
					writes.length === 0
						? "a statement was staged"
						: `a write of ${[...new Set(writes.flatMap((write) => write.facts.map((fact) => fact.type)))].join(", ")} was staged`,
				),
	load: () => Effect.succeed([]),
	highest: () => Effect.succeed(0),
	highestOfKind: () => Effect.succeed(0),
	keyed: () => Effect.succeed(undefined),
	named: () => Effect.succeed([]),
	current: () => Effect.succeed(undefined),
	fork: () => refused("a fork was asked"),
	noLaterThan: () => Effect.succeed([]),
	clock: Effect.sync(() => Date.now()),
	subscribe: () => Stream.never,
	instance: () => Effect.succeed(undefined),
	rows: () => Effect.succeed([]),
	instances: () => Effect.succeed([]),
	waitingFor: () => Effect.succeed([]),
	waitingCount: () => Effect.succeed({ count: 0, more: false }),
	rebuildOpenRequests: Effect.succeed(0),
};
