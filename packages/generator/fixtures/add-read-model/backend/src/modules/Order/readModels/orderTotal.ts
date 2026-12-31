import type { Loaded } from "../repository.ts";
import type { State } from "../state.ts";

export function readOrderTotal({ state }: Loaded): State {
	return state;
}
