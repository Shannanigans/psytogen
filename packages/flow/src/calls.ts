import { randomUUID } from "node:crypto";
import type { Effect } from "effect";
import { MODEL_CALLED } from "./cost.js";
import type { Calling } from "./door.js";
import { knownAs, type StepCost } from "./flow.js";
import type { Fact, StaleWrite, Store, StoreError } from "./store.js";

export interface CalledBy {
	readonly service?: string | undefined;
	readonly caller?: Calling | undefined;
}

export const recordCalls = (
	store: Pick<Store, "append">,
	{ service, caller }: CalledBy,
	costs: ReadonlyArray<StepCost>,
): Effect.Effect<ReadonlyArray<Fact>, StaleWrite | StoreError> => {
	const by = caller === undefined ? undefined : knownAs(caller);
	return store.append([
		{
			entityId: `call:${randomUUID()}`,
			facts: costs.map((cost) => ({
				type: MODEL_CALLED,
				...(service === undefined ? {} : { service }),
				...(by === undefined ? {} : { by }),
				...(caller === undefined ? {} : { source: caller.source }),
				cost,
			})),
			after: 0,
		},
	]);
};
