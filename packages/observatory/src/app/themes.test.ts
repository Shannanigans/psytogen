import { expect, test } from "vitest";
import { THEME_PROPERTIES, type ThemePlace } from "../frame.js";
import { drawnOf, propertiesOf, type ThemeFile, themesOf } from "./themes.js";

const { "./frame.css": css = "" } = import.meta.glob<string>("./frame.css", {
	query: "?raw",
	import: "default",
	eager: true,
});

const SHIPPED = import.meta.glob<string>("../../themes/*.css", {
	query: "?raw",
	import: "default",
	eager: true,
});

type Colour = [number, number, number, number];

const colour = (text: string): Colour | undefined => {
	const hex = /^#([0-9a-f]{6})$/i.exec(text.trim())?.[1];
	if (hex !== undefined)
		return [0, 2, 4]
			.map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
			.concat(1) as Colour;
	const parts = /^rgba?\(([^)]+)\)$/.exec(text.trim())?.[1];
	if (parts === undefined) return undefined;
	const [r = 0, g = 0, b = 0, a = 1] = parts.split(",").map(Number.parseFloat);
	return [r, g, b, a];
};

const colours = (value: string | undefined): Colour[] =>
	[...(value ?? "").matchAll(/#[0-9a-f]{6}|rgba?\([^)]+\)/gi)].flatMap(
		([text]) => {
			const c = colour(text);
			return c === undefined ? [] : [c];
		},
	);

const over = (top: Colour, under: Colour): Colour =>
	[
		...([0, 1, 2] as const).map(
			(i) => top[i] * top[3] + under[i] * (1 - top[3]),
		),
		1,
	] as Colour;

const luminance = ([r, g, b]: Colour): number => {
	const lin = (c: number) =>
		c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4;
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

const ratio = (a: Colour, b: Colour): number => {
	const [x = 0, y = 0] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
};

const TEXTS = [
	"--text-bright",
	"--text",
	"--text-dim",
	"--text-low",
	"--red-text",
	"--blue",
	"--amber",
	"--accent",
];

test("each shipped theme sets every listed property once and nothing else, and each text colour reaches 4.5:1 on each surface it is drawn on", () => {
	expect(Object.keys(SHIPPED).sort()).toEqual(
		["a-dark", "a-light", "b-dark", "b-light"].map(
			(name) => `../../themes/${name}.css`,
		),
	);
	for (const [file, text] of Object.entries(SHIPPED)) {
		const set = [...text.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name);
		expect(set, file).toEqual([...THEME_PROPERTIES]);
		expect(
			text.replace(/--[\w-]+\s*:[^;{}]*;/g, "").replace(/\s+/g, ""),
			file,
		).toBe(":root{}");
		const p = propertiesOf(text);
		const grounds = [p.get("--ground"), p.get("--field")].flatMap(colours);
		const surfaces = grounds.flatMap((ground) => [
			ground,
			...colours(p.get("--pane")).flatMap((pane) => {
				const drawn = over(pane, ground);
				return [
					drawn,
					...[p.get("--select-wash"), p.get("--red-wash")]
						.flatMap(colours)
						.map((wash) => over(wash, drawn)),
				];
			}),
			...[p.get("--raised"), p.get("--card")]
				.flatMap(colours)
				.map((c) => over(c, ground)),
		]);
		const low = TEXTS.flatMap((name) =>
			colours(p.get(name)).flatMap((c) =>
				surfaces
					.map((s) => ratio(c, s))
					.filter((r) => r < 4.5)
					.map((r) => `${name} ${r.toFixed(2)}`),
			),
		);
		expect(surfaces.length, file).toBeGreaterThan(0);
		expect(low, file).toEqual([]);
	}
});

test("a theme is a pair of files, one side of a pair or a single file; a side it lacks, or a theme not found, is drawn with A's", () => {
	const file = (name: string, place: ThemePlace = "psytogen"): ThemeFile => ({
		name,
		place,
		properties: new Map(),
	});
	const themes = themesOf(
		["a-dark.css", "a-light.css", "b-light.css", "b-dark.css"]
			.map((name) => file(name))
			.concat(file("amber-dark.css", "project"), file("solo.css", "user")),
	);
	expect(themes.map((t) => [t.id, t.dark?.name, t.light?.name])).toEqual([
		["a", "a-dark.css", "a-light.css"],
		["b", "b-dark.css", "b-light.css"],
		["solo", "solo.css", "solo.css"],
		["amber", "amber-dark.css", undefined],
	]);
	const drawn = (chosen: string, scheme: "dark" | "light") => {
		const { theme, base, file } = drawnOf(themes, chosen, scheme);
		return [theme, base?.name, file?.name];
	};
	expect(drawn("amber", "dark")).toEqual([
		"amber",
		"a-dark.css",
		"amber-dark.css",
	]);
	expect(drawn("amber", "light")).toEqual([
		"amber",
		"a-light.css",
		"a-light.css",
	]);
	expect(drawn("solo", "light")).toEqual(["solo", "a-light.css", "solo.css"]);
	expect(drawn("gone", "dark")).toEqual(["a", "a-dark.css", "a-dark.css"]);
});

const PLAIN = new Set([
	"none",
	"transparent",
	"currentcolor",
	"inherit",
	"solid",
	"dashed",
	"dotted",
	"inset",
	"no-repeat",
	"left",
	"right",
	"top",
	"bottom",
	"linear-gradient",
	"calc",
	"fixed",
]);

test("the page's CSS reads theme properties for every colour, length, font and duration, sets none of them, and no component's style holds a literal", () => {
	const declarations = [
		...css
			.replace(/\/\*[\s\S]*?\*\//g, "")
			.matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g),
	].map(([, name = "", value = ""]) => ({ name, value }));
	expect(declarations.length).toBeGreaterThan(100);
	const own = new Set(
		declarations.filter((d) => d.name.startsWith("--")).map((d) => d.name),
	);
	const listed = new Set<string>(THEME_PROPERTIES);
	expect([...own].filter((name) => listed.has(name))).toEqual([]);
	const found = declarations.flatMap(({ name, value }) => {
		const read = [...value.matchAll(/var\((--[\w-]+)/g)].map(([, v]) => v);
		const bare = value.replace(/var\(--[\w-]+\)/g, "");
		const words = [...bare.matchAll(/[a-z][\w-]*/gi)].map(([w]) =>
			w.toLowerCase(),
		);
		return [
			...read
				.filter((v) => v !== undefined && !listed.has(v) && !own.has(v))
				.map((v) => `${name}: reads ${v}`),
			...(/#[0-9a-f]{3,8}\b/i.test(bare) ? [`${name}: a # colour`] : []),
			...(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i.test(
				bare,
			)
				? [`${name}: a colour function`]
				: []),
			...(/\d(?:px|pt|pc|cm|mm|in|q|rem)\b/i.test(bare)
				? [`${name}: a length`]
				: []),
			...(/\d(?:ms|s)\b/i.test(bare) ? [`${name}: a duration`] : []),
			...(name !== "content" && /["']/.test(bare) ? [`${name}: a name`] : []),
			...(/^font(?:-family)?$/.test(name) &&
			words.some((w) => w !== "inherit" && w !== "calc")
				? [`${name}: a font`]
				: []),
			...(/(?:^|-)(?:color|background|border|outline|fill|stroke|shadow)/.test(
				name,
			) && words.some((w) => !PLAIN.has(w))
				? [`${name}: a colour word`]
				: []),
		];
	});
	expect(found).toEqual([]);
	const components = import.meta.glob<string>(["./*.tsx", "!./*.test.*"], {
		query: "?raw",
		import: "default",
		eager: true,
	});
	const styles = Object.values(components).flatMap((text) =>
		[...text.matchAll(/style=\{\{([\s\S]*?)\}\}/g)].map(([, inner]) => inner),
	);
	expect(styles.length).toBeGreaterThan(0);
	expect(
		styles.filter((s) => s === undefined || /["'`]|[:\s(]\d/.test(s)),
	).toEqual([]);
});
