import { JournalStore, repository } from "@psytogen/flow";
import { Effect } from "effect";
import { passages as read } from "./retrieval.ts";

export const passagesOf = repository((id: string) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		return yield* Effect.promise(() => read(store.sql, id));
	}),
);
