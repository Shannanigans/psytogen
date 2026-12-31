import { cssVariables, type Theme, tokensCss } from "@psytogen/mapper";

/** Not imported from `docs/excerpt.ts`, which reads a module only the build provides: `vite.config.ts` imports this file. */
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
export const CODE_COLOURS: Record<Theme, Record<CodeRole, string>> = {
	night: {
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
	daylight: {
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

export function codeVariables(theme: Theme): string[] {
	return Object.entries(CODE_COLOURS[theme]).map(
		([role, colour]) => `--code-${role}: ${colour};`,
	);
}

export function codeCss(): string {
	return [
		":root {",
		...codeVariables("night").map((line) => `\t${line}`),
		"}",
		"@media (prefers-color-scheme: light) {",
		"\t:root {",
		...codeVariables("daylight").map((line) => `\t\t${line}`),
		"\t}",
		"}",
		"",
	].join("\n");
}

export function chosenCss(theme: Theme): string {
	return [
		`:root[data-theme="${theme}"] {`,
		`\tcolor-scheme: ${theme === "night" ? "dark" : "light"};`,
		...cssVariables(theme).map((line) => `\t${line}`),
		...codeVariables(theme).map((line) => `\t${line}`),
		"}",
		"",
	].join("\n");
}

export function siteTokensCss(): string {
	return `${tokensCss()}${codeCss()}${chosenCss("night")}${chosenCss("daylight")}`;
}
