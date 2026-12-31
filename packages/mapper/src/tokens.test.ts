import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
	ANGLE,
	COLOURS,
	type ColourToken,
	MARKS,
	MOTION,
	SHAPE,
	TYPE,
	tokensCss,
} from "./tokens.js";

const TABLE: readonly [string, string, string, string, string, string][] = [
	["ground", "the page", "#0A0C0F", "—", "#ECEEF1", "—"],
	["skin", "panels, specimens", "#101318", "—", "#F6F7F9", "—"],
	["raised", "the pressable", "#161A20", "—", "#FFFFFF", "—"],
	["seam", "panel line", "#20252D", "1.27", "#D5D9DF", "1.22"],
	[
		"seam-strong",
		"a seam that must be seen; the pressable's edge",
		"#2C333D",
		"1.54",
		"#BCC2CA",
		"1.54",
	],
	["hatch", "unmanaged stripes", "#2A313A", "1.49", "#CDD2D9", "1.31"],
	["low-vis", "labels, quiet rows", "#7A838F", "5.10", "#646C77", "4.57"],
	["dim", "secondary text", "#949CA7", "7.06", "#4D555F", "6.50"],
	["ink", "text", "#C8CED5", "12.35", "#1E232A", "13.59"],
	[
		"bright",
		"values, selection, the one primary",
		"#EEF1F4",
		"17.27",
		"#0A0C0F",
		"16.85",
	],
	["on-bright", "text on a bright fill", "#0A0C0F", "—", "#F6F7F9", "—"],
	["red", "fails", "#E64D4D", "5.16", "#E64D4D", "3.27"],
	["blue", "holds", "#6F9BF5", "7.16", "#2F5FD0", "4.92"],
	[
		"red-wash",
		"the ground of a row holding a deviation",
		"rgba(230, 77, 77, 0.09)",
		"—",
		"rgba(230, 77, 77, 0.08)",
		"—",
	],
	[
		"glass",
		"the canopy",
		"rgba(22, 26, 32, 0.86)",
		"—",
		"rgba(255, 255, 255, 0.86)",
		"—",
	],
];

function luminance(hex: string): number {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
		const s = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe("the colour table (Colour)", () => {
	test("every token in the table's order, with its role and its two values", () => {
		expect(
			Object.entries(COLOURS).map(([token, { role, night, daylight }]) => [
				token,
				role,
				night,
				daylight,
			]),
		).toEqual(
			TABLE.map(([token, role, night, , daylight]) => [
				token,
				role,
				night,
				daylight,
			]),
		);
	});

	test("one red, #E64D4D, the same in both themes", () => {
		expect([COLOURS.red.night, COLOURS.red.daylight]).toEqual([
			"#E64D4D",
			"#E64D4D",
		]);
	});

	test.each(TABLE.filter(([, , , ratio]) => ratio !== "—"))(
		"%s: its ratio on each theme's ground, recomputed, is the table's to two decimals",
		(token, _role, _night, nightRatio, _daylight, daylightRatio) => {
			const value = COLOURS[token as keyof typeof COLOURS];
			expect([
				contrast(value.night, COLOURS.ground.night).toFixed(2),
				contrast(value.daylight, COLOURS.ground.daylight).toFixed(2),
			]).toEqual([nightRatio, daylightRatio]);
		},
	);

	test("the three ratios no row of the table states: the night blue on white, the daylight blue on the night ground, red on white", () => {
		expect([
			contrast(COLOURS.blue.night, "#FFFFFF").toFixed(2),
			contrast(COLOURS.blue.daylight, COLOURS.ground.night).toFixed(2),
			contrast(COLOURS.red.night, "#FFFFFF").toFixed(2),
		]).toEqual(["2.73", "3.42", "3.80"]);
	});
});

describe("the signals, the type, the angle, the shapes and motion", () => {
	test("the ten signals: each mark, its words, its colour and its bar", () => {
		expect(
			Object.entries(MARKS).map(([signal, { mark, means, colour, bar }]) => [
				signal,
				mark,
				means,
				colour,
				bar ?? "",
			]),
		).toEqual([
			["holds", "●", "holds", "blue", ""],
			["fails", "▲", "fails", "red", ""],
			["waits", "◇", "waits", "ink", ""],
			["runs", "▷", "runs", "ink", ""],
			["notRun", "○", "not run", "low-vis", ""],
			["unmanaged", "╱", "unmanaged", "hatch", ""],
			["added", "+", "added", "blue", "solid"],
			["removed", "−", "removed", "red", "dotted"],
			["changed", "~", "changed", "bright", "double"],
			["selected", "▌", "selected", "bright", ""],
		]);
	});

	test("the two stacks verbatim, the five sizes, the label's form and tabular digits", () => {
		expect(TYPE).toEqual({
			mono: 'ui-monospace, "SF Mono", SFMono-Regular, "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace',
			sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
			size: { label: 10.5, data: 12, prose: 13, panelTitle: 15, viewTitle: 20 },
			label: { tracking: "0.14em", case: "uppercase", colour: "low-vis" },
			digits: "tabular-nums",
		});
	});

	test("one angle, 60, and every length it derives computed from it exactly, and to two decimals as written here", () => {
		expect(ANGLE).toBe(60);
		const radians = (ANGLE * Math.PI) / 180;
		const rise = 8;
		const width = 8;
		const pitch = 7;
		expect(SHAPE.chamfer).toEqual({ rise, run: rise / Math.tan(radians) });
		expect(SHAPE.trailingEdge).toEqual({
			width,
			depth: (width / 2) * Math.tan(radians),
		});
		expect(SHAPE.hatch).toEqual({
			stroke: 1.5,
			pitch,
			gradient: 180 - ANGLE,
			tile: {
				width: pitch / Math.sin(radians),
				height: pitch / Math.cos(radians),
			},
		});
		expect(
			[
				SHAPE.chamfer.run,
				SHAPE.trailingEdge.depth,
				SHAPE.hatch.tile.width,
				SHAPE.hatch.tile.height,
			].map((length) => length.toFixed(2)),
		).toEqual(["4.62", "6.93", "8.08", "14.00"]);
		expect(SHAPE.hatch.gradient).toBe(120);
		expect([SHAPE.seam, SHAPE.reticle, SHAPE.canopy, MOTION]).toEqual([
			1,
			{ tick: 9, stroke: 1 },
			{ blur: 8, border: 1 },
			{ settleMs: 600 },
		]);
	});
});

describe("the CSS block (tokensCss)", () => {
	test("tokensCss: :root holds each token once with its night value, the light query each once with its daylight value; nothing else, no & < or >", () => {
		const css = tokensCss();
		expect(css).toBe(
			[
				":root {",
				...TABLE.map(([token, , night]) => `\t--${token}: ${night};`),
				"}",
				"@media (prefers-color-scheme: light) {",
				"\t:root {",
				...TABLE.map(
					([token, , , , daylight]) => `\t\t--${token}: ${daylight};`,
				),
				"\t}",
				"}",
				"",
			].join("\n"),
		);
		expect(["&", "<", ">"].filter((c) => css.includes(c))).toEqual([]);
	});
});

describe("theme A, the observatory's statement of the palette", () => {
	const SHARED: readonly [string, ColourToken][] = [
		["--ground", "ground"],
		["--pane", "skin"],
		["--raised", "raised"],
		["--seam", "seam"],
		["--seam-strong", "seam-strong"],
		["--hatch", "hatch"],
		["--text", "ink"],
		["--text-bright", "bright"],
		["--text-on-accent", "on-bright"],
		["--red", "red"],
	];

	test.each([
		["dark", "night"],
		["light", "daylight"],
	] as const)(
		"a-%s.css holds each value it shares with the tokens as the tokens hold it",
		(file, theme) => {
			const set = new Map(
				[
					...readFileSync(
						new URL(`../../observatory/themes/a-${file}.css`, import.meta.url),
						"utf8",
					).matchAll(/(--[\w-]+)\s*:\s*([^;{}]*);/g),
				].map(([, name, value = ""]) => [
					name,
					value.replace(/\s+/g, " ").trim(),
				]),
			);
			expect(
				[
					...SHARED.map(([name]) => name),
					"--font-mono",
					"--font-sans",
					"--t-beat",
					"--chamfer",
				].map((name) => set.get(name)?.toLowerCase()),
			).toEqual(
				[
					...SHARED.map(([, token]) => COLOURS[token][theme]),
					TYPE.mono,
					TYPE.sans,
					`${MOTION.settleMs}ms`,
					`${SHAPE.chamfer.run.toFixed(2)}px`,
				].map((value) => value.toLowerCase()),
			);
		},
	);
});
