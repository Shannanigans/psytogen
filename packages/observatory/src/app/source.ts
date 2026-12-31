import { type Act, ASKING_FIRST, SCREENS, type Screen } from "../frame.js";
import type { Held, WrittenBy } from "../written.js";

/** Fixed when the page is built, so a written page holds none of the code this guards. */
export const WRITTEN: boolean = import.meta.env.MODE === "written";

export type Source =
	| { readonly kind: "served" }
	| {
			readonly kind: "written";
			readonly by: WrittenBy;
			readonly held: Held;
	  };

let file: { readonly by: WrittenBy; readonly held: Held } | undefined;

export function writeFrom(by: WrittenBy, held: Held): void {
	file = { by, held };
}

export function pageSource(): Source {
	if (!WRITTEN) return { kind: "served" };
	if (file === undefined)
		throw new Error("the written page's data is not read");
	return { kind: "written", ...file };
}

const WRITTEN_SCREENS: readonly Screen[] = ["map", "settings"];

export const drawsScreen = (screen: Screen): boolean =>
	!WRITTEN ||
	WRITTEN_SCREENS.includes(screen) ||
	(screen === "evals" && file?.held(["evals"], "") !== undefined);

export function drawsAct(act: Act): boolean {
	if (!WRITTEN) return true;
	if (act === "watching" || act === "open" || ASKING_FIRST.includes(act))
		return false;
	if (act === "changes") return file?.by === "diff";
	return SCREENS.every((s) => s.path !== act || drawsScreen(s.path));
}

export const DRAWS_MACHINE: boolean = !WRITTEN;
