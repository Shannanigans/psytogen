import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { KEY, THEME_SCRIPT, ThemeChoice } from "./Theme.tsx";
import { siteTokensCss, THEME_COLOURS, themeVariables } from "./tokens.ts";

function named(stored: string | null | "throws") {
	const dataset: Record<string, string> = {};
	const head: string[] = [];
	const localStorage = {
		getItem(key: string) {
			if (stored === "throws") throw new Error("storage refused");
			return key === KEY ? stored : null;
		},
	};
	new Function("localStorage", "document", THEME_SCRIPT)(localStorage, {
		documentElement: { dataset },
		head: {
			insertAdjacentHTML: (_at: string, html: string) => head.push(html),
		},
	});
	return {
		theme: dataset.theme,
		colour: /content=(\S+)>/.exec(head.join())?.[1],
	};
}

describe("the head's script", () => {
	test.each([
		["day", "day"],
		["night", "night"],
		["system", undefined],
		[null, undefined],
		["dark", "night"],
		["blue", "night"],
		["light", "day"],
		["daylight", "day"],
		["throws", undefined],
	] as const)(
		"with %s kept, names %s on the root and gives the browser's bars its colour",
		(stored, theme) => {
			expect(named(stored)).toEqual({
				theme,
				colour: theme && THEME_COLOURS[theme],
			});
		},
	);

	test("holds no `</script`, which would end its element early, and no single quote", () => {
		expect(THEME_SCRIPT).not.toMatch(/<\/script/i);
		expect(THEME_SCRIPT).not.toContain("'");
	});
});

test("the control, as the server renders it, holds every icon and says no theme: which is in force is the browser's to say", () => {
	const html = renderToString(<ThemeChoice />);
	expect(html).toMatch(
		/^<button type="button" class="mode" aria-label="Theme"/,
	);
	expect(
		[...html.matchAll(/<svg class="(\w+)"/g)].map(([, name]) => name),
	).toEqual(["day", "night", "system"]);
});

test("night is the root's own, day the root's named so, and with none named the system's light is day", () => {
	const css = siteTokensCss();
	const [first, day, system] = css.split(/^(?=:root\[|@media)/m);
	const lines = (theme: "night" | "day") => themeVariables(theme).join("\n\t");
	expect(first).toBe(`:root {\n\t${lines("night")}\n}\n`);
	expect(day).toBe(`:root[data-theme="day"] {\n\t${lines("day")}\n}\n`);
	expect(system).toBe(
		`@media (prefers-color-scheme: light) {\n:root:not([data-theme]) {\n\t${lines("day")}\n}\n}\nhtml {\n\tbackground: var(--brink);\n}\n`,
	);
});
