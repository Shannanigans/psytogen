import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import { startedFrom } from "./from.ts";
import { FROM_ENTITY, FROM_PAGE, NONE } from "./limits.ts";

const LONGEST = 10_000;

const bound = (most: number | typeof NONE) => most;

const at = (most: number | typeof NONE): number =>
	most === NONE ? 1_000 : Math.min(Math.floor(most), LONGEST);

const over = (most: number | typeof NONE): number[] =>
	most === NONE || most >= LONGEST ? [] : [Math.floor(most) + 1];

const page = bound(FROM_PAGE);
const entity = bound(FROM_ENTITY);

const decoded = (from: unknown) =>
	Schema.decodeUnknownResult(Schema.Struct({ from: startedFrom }))(
		from === undefined ? {} : { from },
	);

const taken = (from: unknown) => decoded(from)._tag === "Success";

const parsed = (from: unknown) => {
	const result = decoded(from);
	if (result._tag === "Failure") throw new Error(String(result.failure));
	return result.success.from;
};

describe("a start's from", () => {
	test("is optional, and so is its entity; its page is not", () => {
		expect(taken(undefined)).toBe(true);
		expect(taken({ page: "" })).toBe(true);
		expect(taken({ entity: "" })).toBe(false);
	});

	test("each part at its bound is taken; a bound that is NONE refuses no length", () => {
		const from = {
			page: "p".repeat(at(page)),
			entity: "e".repeat(at(entity)),
		};
		expect(parsed(from)).toEqual(from);
		const astral = { page: "\u{1F600}".repeat(at(page)) };
		expect(parsed(astral)).toEqual(astral);
	});

	test("a list of tools beside the page is dropped, never kept", () => {
		expect(parsed({ page: "", entity: "", tools: ["get"] })).toEqual({
			page: "",
			entity: "",
		});
	});

	test("each bound is stated in the input's JSON Schema, as an MCP tool lists it, and a bound that is NONE states none", () => {
		const document = Schema.toJsonSchemaDocument(
			Schema.Struct({ from: startedFrom }),
		);
		const text = JSON.stringify(document);
		for (const most of [page, entity]) {
			expect(text.includes(`"maxLength":${most}`)).toBe(most !== NONE);
		}
	});

	test("a page and an entity one past its bound are each refused", () => {
		const refused = [
			...over(page).map((n) => ({ page: "p".repeat(n) })),
			...over(entity).map((n) => ({ page: "", entity: "e".repeat(n) })),
		];
		for (const from of refused) {
			expect(taken(from)).toBe(false);
		}
	});
});
