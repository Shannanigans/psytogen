export type Theme = "night" | "day";

export type CodeRole =
	| "ground"
	| "text"
	| "comment"
	| "string"
	| "property"
	| "keyword"
	| "number"
	| "function"
	| "type";

/** One Dark and One Light, each colour short of 4.5:1 on its ground moved in lightness alone until it reaches it. */
export const CODE_COLOURS: Record<
	"dark" | "light",
	Record<CodeRole, string>
> = {
	dark: {
		ground: "#282C34",
		text: "#ABB2BF",
		comment: "#8C93A1",
		string: "#98C379",
		property: "#E17079",
		keyword: "#C678DD",
		number: "#D19A66",
		function: "#61AFEF",
		type: "#D19A66",
	},
	light: {
		ground: "#FAFAFA",
		text: "#383A42",
		comment: "#72737B",
		string: "#418140",
		property: "#DB3021",
		keyword: "#A626A4",
		number: "#A86301",
		function: "#2C6AF0",
		type: "#A86301",
	},
};

const NIGHT = {
	ground: "#050b18",
	centre: "#060e1e",
	brink: "#02060e",
	pane: "#081122",
	raised: "#0f1c35",
	seam: "#1a2a48",
	seam2: "#30466f",
	bright: "#f1f6ff",
	text: "#c0cee6",
	dim: "#94a6c6",
	low: "#7c8fb2",
	blue: "#3b82f6",
	"blue-t": "#6ba2fa",
	"blue-w": "#0e2550",
	red: "#e64d4d",
	"red-t": "#ee6a6a",
	"red-w": "#2a1220",
	ink: "#07080a",
	band: "#0a1529",
	card: "#0f1c35",
	edge: "#2c416a",
	sedge: "#56709f",
	line: "#41588a",
	inv: "#f4f6f8",
	"inv-t": "#07080a",
	flow: "#56709f",
	"on-blue": "#07080a",
	grain: "0.05",
	glow: "var(--bright)",
	bloom:
		"0 0 7px color-mix(in srgb, var(--bright) 26%, transparent), 0 0 22px color-mix(in srgb, var(--bright) 12%, transparent)",
};

const DAY: typeof NIGHT = {
	ground: "#e9ebee",
	centre: "#f9fafb",
	brink: "#e9ebee",
	pane: "#f6f7f8",
	raised: "#fff",
	seam: "#cfd3d8",
	seam2: "#a3aab3",
	bright: "#060708",
	text: "#1d2126",
	dim: "#454c55",
	low: "#59616b",
	blue: "#2563eb",
	"blue-t": "#1d55d0",
	"blue-w": "#dfe8fb",
	red: "#e64d4d",
	"red-t": "#b32a2a",
	"red-w": "#fbe3e3",
	ink: "#07080a",
	band: "#eceef0",
	card: "#fff",
	edge: "#a9b0b9",
	sedge: "#6b737d",
	line: "#8d959f",
	inv: "#060708",
	"inv-t": "#f6f7f8",
	flow: "#c9ced4",
	"on-blue": "#ffffff",
	grain: "0.05",
	glow: "var(--raised)",
	bloom: "0 1px 0 var(--raised), 0 0 14px var(--raised)",
};

/** What a phone draws around the page: the masthead's own ground. */
export const THEME_COLOURS: Readonly<Record<Theme, string>> = {
	night: NIGHT.ground,
	day: DAY.ground,
};

export function themeVariables(theme: Theme): string[] {
	const [values, code, scheme] =
		theme === "day"
			? [DAY, CODE_COLOURS.light, "light"]
			: [NIGHT, CODE_COLOURS.dark, "dark"];
	return [
		`color-scheme: ${scheme};`,
		...Object.entries(values).map(([name, value]) => `--${name}: ${value};`),
		...Object.entries(code).map(
			([role, colour]) => `--code-${role}: ${colour};`,
		),
	];
}

const rule = (selector: string, theme: Theme) =>
	`${selector} {\n${themeVariables(theme)
		.map((line) => `\t${line}\n`)
		.join("")}}\n`;

/** Written into every page's head, ahead of its stylesheets: no page is painted without them. With no theme on the root the system's is followed, with JavaScript off too. */
export function siteTokensCss(): string {
	return [
		rule(":root", "night"),
		rule(':root[data-theme="day"]', "day"),
		`@media (prefers-color-scheme: light) {\n${rule(":root:not([data-theme])", "day")}}\n`,
		"html {\n\tbackground: var(--brink);\n}\n",
	].join("");
}
