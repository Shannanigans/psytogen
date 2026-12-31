import { expect, test } from "vitest";
import { rowsHeld } from "./read-person.js";

test("a table's row naming the person alone is handed whole, one naming another beside them is withheld with why and says nothing of whom, and a full page says where the next begins", () => {
	const rows = [
		{ id: "a", text: "ADA", by: "user:ada", about: null },
		{ id: "b", text: "BOTH", by: "ada", about: "bob" },
		{ id: "c", text: "ADA", by: "ada", about: "ada" },
	];
	const page = rowsHeld("ada", ["by", "about"], rows, 3);
	expect(page).toEqual({
		items: [
			{ id: "a", data: { text: "ADA", by: "user:ada", about: null } },
			{
				id: "b",
				data: null,
				withheld: [
					{ field: "text", why: "it is the text of several people at once" },
				],
			},
			{ id: "c", data: { text: "ADA", by: "ada", about: "ada" } },
		],
		next: "c",
	});
	expect(JSON.stringify(page)).not.toMatch(/BOTH|bob/);
	expect(rowsHeld("ada", ["by", "about"], rows, 4)).not.toHaveProperty("next");
});
