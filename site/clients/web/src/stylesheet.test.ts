import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { KINDS } from "./docs/excerpt.ts";

const SRC = new URL("./", import.meta.url);

const CSS = ["./site.css", "./shell.css"]
	.map((sheet) => readFileSync(new URL(sheet, import.meta.url), "utf8"))
	.join("\n")
	.replace(/\/\*[\s\S]*?\*\//g, "");

const RULES = [...CSS.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(
	([, selector = "", body = ""]) => ({
		selector: selector.trim(),
		declarations: Object.fromEntries(
			body
				.split(";")
				.map((line) => line.trim())
				.filter((line) => line !== "")
				.map((line) => [
					line.slice(0, line.indexOf(":")).trim(),
					line.slice(line.indexOf(":") + 1).trim(),
				]),
		),
	}),
);

test("no two stylesheets begin a rule with one class, since every page loads them all, but where one draws within the other's part", () => {
	const sheets = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
		(path) => path.endsWith(".css"),
	);
	const styledBy = new Map<string, Set<string>>();
	for (const sheet of sheets)
		for (const [, name = ""] of readFileSync(
			new URL(sheet, SRC),
			"utf8",
		).matchAll(/^\t*\.([\w-]+)[^;\n]*[,{]$/gm))
			styledBy.set(name, (styledBy.get(name) ?? new Set()).add(sheet));
	expect(
		Object.fromEntries(
			[...styledBy]
				.filter(([, by]) => by.size > 1)
				.map(([name, by]) => [name, [...by].toSorted()]),
		),
	).toEqual({
		doc: ["explorer/explorer.css", "site.css"],
		map: ["hero/hero.css", "walk/walk.css"],
	});
});

describe("the masthead keeps its place", () => {
	test("the root keeps the scrollbar's room on a page that does not scroll", () => {
		const root = RULES.find(({ selector }) => selector === ":root");
		expect(root?.declarations["scrollbar-gutter"]).toBe("stable");
	});

	test("the current page's link differs from the others in nothing that moves them", () => {
		const current = RULES.filter(({ selector }) =>
			selector.includes("aria-current"),
		);
		expect(current.length).toBeGreaterThan(0);
		for (const { selector, declarations } of current)
			for (const property of Object.keys(declarations))
				expect(
					["color", "font-weight", "box-shadow"],
					`${selector} sets ${property}`,
				).toContain(property);
	});
});

describe("code reads as code", () => {
	test("a word of code stands on code's ground, in code's plain text, inside a seam", () => {
		const code = RULES.find(({ selector }) => selector === "code");
		expect(code?.declarations.background).toBe("var(--code-ground)");
		expect(code?.declarations.color).toBe("var(--code-text)");
		expect(code?.declarations.border).toMatch(/^1px solid var\(--/);
	});

	test("an excerpt stands on code's ground, in code's plain text", () => {
		const block = RULES.find(({ selector }) => selector === ".sample pre.code");
		expect(block?.declarations.background).toBe("var(--code-ground)");
		expect(block?.declarations.color).toBe("var(--code-text)");
	});

	test("each kind of token an excerpt is cut into, and no other, is coloured by code's colour for it", () => {
		const classed = RULES.filter(({ selector }) =>
			selector.startsWith(".code .s-"),
		);
		expect(classed.map(({ selector }) => selector).toSorted()).toEqual(
			KINDS.map((kind) => `.code .s-${kind}`).toSorted(),
		);
		for (const { selector, declarations } of classed)
			expect(declarations.color, selector).toBe(
				`var(--code-${selector.slice(".code .s-".length)})`,
			);
	});

	test("a comment is in italics, as both themes draw it", () => {
		const comment = RULES.find(
			({ selector }) => selector === ".code .s-comment",
		);
		expect(comment?.declarations["font-style"]).toBe("italic");
	});
});
