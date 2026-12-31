import { expect, test } from "vitest";
import { editorLink } from "./editor.js";

const ROOT = "/Users/someone/code/my project";

test("a link is the editor's address for the root joined with the path, each part percent-encoded, at its line where one is given", () => {
	expect(editorLink("vscode", ROOT, "backend/src/a b#c?d%e.ts", 12)).toBe(
		"vscode://file/Users/someone/code/my%20project/backend/src/a%20b%23c%3Fd%25e.ts:12",
	);
	expect(editorLink("cursor", ROOT, "psytogen.ts")).toBe(
		"cursor://file/Users/someone/code/my%20project/psytogen.ts",
	);
});

test("no link with no editor or no root, nor for a path that is absolute, empty, holds . or .., a NUL, a backslash or a control character", () => {
	expect(editorLink("none", ROOT, "psytogen.ts")).toBeUndefined();
	expect(editorLink("vscode", undefined, "psytogen.ts")).toBeUndefined();
	for (const file of [
		"",
		"/etc/passwd",
		"../outside.ts",
		"backend/../../outside.ts",
		"backend/./a.ts",
		"backend//a.ts",
		"backend/a\u0000.ts",
		"backend\\..\\a.ts",
		"backend/a\n.ts",
	])
		expect(editorLink("vscode", ROOT, file), JSON.stringify(file)).toBe(
			undefined,
		);
	expect(editorLink("vscode", "/x/../y", "a.ts")).toBeUndefined();
});

test("the link to a file is built in editor.ts alone: no other source of the page writes an editor's file address", () => {
	const sources = import.meta.glob<string>(
		["../**/*.ts", "../**/*.tsx", "!../**/*.test.*"],
		{ query: "?raw", import: "default", eager: true },
	);
	expect(
		Object.entries(sources)
			.filter(([, text]) => text.includes("://file"))
			.map(([file]) => file),
	).toEqual(["./editor.ts"]);
});
