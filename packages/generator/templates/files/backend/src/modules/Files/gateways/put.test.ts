import { Effect } from "effect";
import { expect, test } from "vitest";
import { MAX_FILE_BYTES, NONE } from "../../Journal/limits.ts";
import { put } from "./put.ts";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const refused = (person: string, bytes: Uint8Array) =>
	Effect.runPromise(Effect.result(put(person, bytes)));

test("a kind not kept, a file over the cap and an id that would leave its prefix are refused before the store is reached", async () => {
	const svg = new TextEncoder().encode("<svg/>");
	const most: number | typeof NONE = MAX_FILE_BYTES;
	const large =
		most === NONE ? [] : [new Uint8Array(Math.max(most + 1, PNG.length))];
	for (const bytes of large) bytes.set(PNG);
	for (const bytes of [svg, ...large]) {
		expect(await refused("ada", bytes)).toMatchObject({
			_tag: "Failure",
			failure: { kind: "invalid" },
		});
	}
	expect(await refused("../bob", Uint8Array.from(PNG))).toMatchObject({
		_tag: "Failure",
		failure: {
			reason:
				"a file is kept under a person's id, and this is none a key may hold",
			kind: "invalid",
		},
	});
});
