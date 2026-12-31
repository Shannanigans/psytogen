import { describe, expect, test } from "vitest";
import { KINDS } from "./docs/excerpt.ts";
import {
	CODE_COLOURS,
	type CodeRole,
	codeCss,
	codeVariables,
} from "./tokens.ts";

const PUBLISHED: Record<
	"night" | "daylight",
	Record<CodeRole, [number, number, number]>
> = {
	night: {
		ground: [220, 13, 18],
		text: [220, 14, 71],
		comment: [220, 10, 40],
		string: [95, 38, 62],
		property: [355, 65, 65],
		keyword: [286, 60, 67],
		number: [29, 54, 61],
		function: [207, 82, 66],
		type: [29, 54, 61],
	},
	daylight: {
		ground: [230, 1, 98],
		text: [230, 8, 24],
		comment: [230, 4, 64],
		string: [119, 34, 47],
		property: [5, 74, 59],
		keyword: [301, 63, 40],
		number: [35, 99, 36],
		function: [221, 87, 60],
		type: [35, 99, 36],
	},
};

function hex(hue: number, saturation: number, lightness: number): string {
	const s = saturation / 100;
	const l = lightness / 100;
	const a = s * Math.min(l, 1 - l);
	const channel = (n: number) => {
		const k = (n + hue / 30) % 12;
		const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
		return Math.round(value * 255)
			.toString(16)
			.padStart(2, "0");
	};
	return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}

function luminance(colour: string): number {
	const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
		const c = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, other: string): number {
	const [light, dark] = [luminance(one), luminance(other)].toSorted(
		(a, b) => b - a,
	);
	return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const THEMES = ["night", "daylight"] as const;
const ROLES = Object.keys(PUBLISHED.night).filter(
	(role): role is Exclude<CodeRole, "ground"> => role !== "ground",
);

describe("code's colours", () => {
	test("give a colour for code's ground, its plain text, and every kind of token an excerpt is cut into, in both themes", () => {
		for (const theme of THEMES)
			expect(Object.keys(CODE_COLOURS[theme]).toSorted()).toEqual(
				["ground", "text", ...KINDS].toSorted(),
			);
	});

	test("set code's ground as One Dark and One Light publish it", () => {
		for (const theme of THEMES)
			expect(CODE_COLOURS[theme].ground).toBe(hex(...PUBLISHED[theme].ground));
	});

	describe.each(THEMES)("%s", (theme) => {
		const ground = CODE_COLOURS[theme].ground;

		test.each(ROLES)("%s stands at 4.5:1 or more on code's ground", (role) => {
			expect(
				contrast(CODE_COLOURS[theme][role], ground),
			).toBeGreaterThanOrEqual(4.5);
		});

		test.each(ROLES)(
			"%s is the theme's as published, or the least change of its lightness, in steps of 0.1, that stands at 4.5:1",
			(role) => {
				const [hue, saturation, lightness] = PUBLISHED[theme][role];
				const step = theme === "night" ? 1 : -1;
				let tenths = lightness * 10;
				while (contrast(hex(hue, saturation, tenths / 10), ground) < 4.5)
					tenths += step;
				expect(CODE_COLOURS[theme][role]).toBe(
					hex(hue, saturation, tenths / 10),
				);
			},
		);
	});

	test("are written night first on the root, then daylight's when the system asks for a light scheme", () => {
		expect(codeCss()).toBe(
			[
				":root {",
				...codeVariables("night").map((line) => `\t${line}`),
				"}",
				"@media (prefers-color-scheme: light) {",
				"\t:root {",
				...codeVariables("daylight").map((line) => `\t\t${line}`),
				"\t}",
				"}",
				"",
			].join("\n"),
		);
		expect(codeVariables("night")).toContain("--code-ground: #282C34;");
		expect(codeVariables("daylight")).toContain("--code-ground: #FAFAFA;");
	});
});
