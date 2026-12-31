import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { MEANS } from "../pages/DoclifecyclePage.tsx";
import { ARROWS, LIFECYCLE } from "./flows.ts";

test("the printed states and moves are the installed engine's, and the printed guarantees the suite's cases and results", () => {
	const script = fileURLToPath(
		new URL("../../../../scripts/flows.mjs", import.meta.url),
	);
	const checked = spawnSync(process.execPath, [script, "check"], {
		encoding: "utf8",
	});
	expect(checked.stderr).toBe("");
	expect(checked.status).toBe(0);
});

test("the lifecycle's diagram has an arrow for each usual move and for no other, and each state says what it means", () => {
	const drawn = Object.values(ARROWS).flatMap(({ from, to }) =>
		from.flatMap((each) => to.map((other) => `${each} to ${other}`)),
	);
	expect(drawn.toSorted()).toEqual(
		LIFECYCLE.moves
			.filter(({ usual }) => usual)
			.map(({ from, to }) => `${from} to ${to}`)
			.toSorted(),
	);
	expect(Object.keys(MEANS)).toEqual(
		LIFECYCLE.states.map(({ state }) => state),
	);
});
