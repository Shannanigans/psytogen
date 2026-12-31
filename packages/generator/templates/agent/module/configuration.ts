import { type Store, visible } from "@psytogen/flow";
import { Effect } from "effect";
import { entityId } from "./facts.ts";
import { fold } from "./repository.ts";
import { initial, type State, standingOf } from "./state.ts";

export const stateOf = (
	store: Store,
	id: string,
): Effect.Effect<{ state: State; seq: number }> =>
	Effect.map(Effect.orDie(store.load(entityId(id))), (held) => ({
		state: visible(held).reduce(fold, initial),
		seq: held.at(-1)?.seq ?? 0,
	}));

export const configurationOf = (
	store: Store,
	id: string,
): Effect.Effect<State | undefined> =>
	Effect.map(stateOf(store, id), ({ state }) =>
		standingOf(state) === "unconfigured" ? undefined : state,
	);
