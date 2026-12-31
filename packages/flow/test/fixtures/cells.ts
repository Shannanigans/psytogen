import { Effect } from "effect";
import { conditionsOf } from "../../src/condition.js";
import type { Store } from "../../src/store.js";

export const cellOf = async (store: Store, id: string) => {
	const [cell] = await Effect.runPromise(conditionsOf(store, [id]));
	if (cell === undefined) throw new Error(`no row of ${id}`);
	return cell;
};
