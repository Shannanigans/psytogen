import type { Loaded } from "../repository.ts";
import type { State } from "../state.ts";

export function read{{Name}}({ state }: Loaded): State {
	return state;
}
