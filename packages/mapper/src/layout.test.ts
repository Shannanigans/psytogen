import { expect, test } from "vitest";
import { placeOf } from "./layout.js";

test("a migration's recorded history is where its migration is, and any other history is in no place", () => {
	const flows = "backend/src/modules/Order/flows";
	expect(placeOf(`${flows}/fulfil.from-1.ts`)).toBeDefined();
	expect(placeOf(`${flows}/fulfil.from-1.history.json`)).toBe(
		placeOf(`${flows}/fulfil.from-1.ts`),
	);
	for (const stray of ["fulfil.history.json", "fulfil.from-1.json"]) {
		expect(placeOf(`${flows}/${stray}`), stray).toBeUndefined();
	}
});
