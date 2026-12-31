import { cssVariables, tokensCss } from "@psytogen/mapper";
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { CHOICES, KEY, THEME_SCRIPT, ThemeChoice } from "./Theme.tsx";
import { chosenCss, codeCss, codeVariables, siteTokensCss } from "./tokens.ts";

function named(stored: string | null | "throws"): string | undefined {
	const dataset: Record<string, string> = {};
	const localStorage = {
		getItem(key: string) {
			if (stored === "throws") throw new Error("storage refused");
			return key === KEY ? stored : null;
		},
	};
	new Function("localStorage", "document", THEME_SCRIPT)(localStorage, {
		documentElement: { dataset },
	});
	return dataset.theme;
}

describe("the head's script", () => {
	test.each([
		["night", "night"],
		["daylight", "daylight"],
		[null, undefined],
		["system", undefined],
		["blue", undefined],
		["throws", undefined],
	] as const)("with %s kept, names %s on the root", (stored, theme) => {
		expect(named(stored)).toBe(theme);
	});

	test("holds no `</script`, which would end its element early, and no single quote", () => {
		expect(THEME_SCRIPT).not.toMatch(/<\/script/i);
		expect(THEME_SCRIPT).not.toContain("'");
	});
});

describe("the control, as the server renders it", () => {
	const html = renderToString(<ThemeChoice />);

	test("is a group named Theme of one button a choice, in order, each named as its word is written", () => {
		expect(html).toMatch(/^<fieldset class="theme" aria-label="Theme">/);
		expect(
			[
				...html.matchAll(
					/<button type="button" value="([^"]+)" aria-label="([^"]+)">([^<]+)<\/button>/g,
				),
			].map(([, value, label, name]) => [value, label, name]),
		).toEqual(CHOICES.map(({ value, name }) => [value, name, name]));
	});

	test("presses no button: which is in force is the browser's to say", () => {
		expect(html).not.toContain("aria-pressed");
	});
});

describe("the stylesheet's tokens under a named root", () => {
	test.each([
		["night", "dark"],
		["daylight", "light"],
	] as const)(
		"%s: every token of the theme, code's among them, and its colour scheme",
		(theme, scheme) => {
			const css = chosenCss(theme);
			expect(css.startsWith(`:root[data-theme="${theme}"] {\n`)).toBe(true);
			expect(css).toContain(`\tcolor-scheme: ${scheme};\n`);
			for (const line of [...cssVariables(theme), ...codeVariables(theme)])
				expect(css).toContain(`\t${line}\n`);
		},
	);

	test("come after the system's, the design's then code's, which a root naming nothing keeps", () => {
		expect(siteTokensCss()).toBe(
			`${tokensCss()}${codeCss()}${chosenCss("night")}${chosenCss("daylight")}`,
		);
	});
});
