import { expect, test } from "vitest";
import { ASKING_FIRST, DIALOGS, SCREENS } from "../frame.js";
import { held, type Place } from "./keys.js";

test("on every screen, and over each dialog, each key has one meaning: none bound twice, none the start of another, none a capital but an act that asks first, a letter or a digit with shift, shift taken with an arrow alone", () => {
	const places: Place[] = [...SCREENS.map((s) => s.path), ...DIALOGS];
	for (const place of places) {
		const presses = held(place).flatMap((k) => k.press);
		expect(
			presses.filter((p, i) => presses.indexOf(p) !== i),
			place,
		).toEqual([]);
		expect(
			presses.filter((p) => presses.some((q) => q.startsWith(`${p} `))),
			place,
		).toEqual([]);
		const asking = held(place)
			.filter((k) => ASKING_FIRST.includes(k.act))
			.flatMap((k) => k.press);
		expect(
			presses.filter(
				(p) =>
					(/(^| )[A-Z]$/.test(p) && !asking.includes(p)) ||
					/shift\+(?!arrow(?:up|down|left|right)$)/.test(p),
			),
			place,
		).toEqual([]);
	}
});
