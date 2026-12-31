export type Theme = "night" | "daylight";

export type ColourToken =
	| "ground"
	| "skin"
	| "raised"
	| "seam"
	| "seam-strong"
	| "hatch"
	| "low-vis"
	| "dim"
	| "ink"
	| "bright"
	| "on-bright"
	| "red"
	| "blue"
	| "red-wash"
	| "glass";

export const COLOURS: Readonly<
	Record<ColourToken, { role: string; night: string; daylight: string }>
> = {
	ground: { role: "the page", night: "#0A0C0F", daylight: "#ECEEF1" },
	skin: { role: "panels, specimens", night: "#101318", daylight: "#F6F7F9" },
	raised: { role: "the pressable", night: "#161A20", daylight: "#FFFFFF" },
	seam: { role: "panel line", night: "#20252D", daylight: "#D5D9DF" },
	"seam-strong": {
		role: "a seam that must be seen; the pressable's edge",
		night: "#2C333D",
		daylight: "#BCC2CA",
	},
	hatch: { role: "unmanaged stripes", night: "#2A313A", daylight: "#CDD2D9" },
	"low-vis": {
		role: "labels, quiet rows",
		night: "#7A838F",
		daylight: "#646C77",
	},
	dim: { role: "secondary text", night: "#949CA7", daylight: "#4D555F" },
	ink: { role: "text", night: "#C8CED5", daylight: "#1E232A" },
	bright: {
		role: "values, selection, the one primary",
		night: "#EEF1F4",
		daylight: "#0A0C0F",
	},
	"on-bright": {
		role: "text on a bright fill",
		night: "#0A0C0F",
		daylight: "#F6F7F9",
	},
	red: { role: "fails", night: "#E64D4D", daylight: "#E64D4D" },
	blue: { role: "holds", night: "#6F9BF5", daylight: "#2F5FD0" },
	"red-wash": {
		role: "the ground of a row holding a deviation",
		night: "rgba(230, 77, 77, 0.09)",
		daylight: "rgba(230, 77, 77, 0.08)",
	},
	glass: {
		role: "the canopy",
		night: "rgba(22, 26, 32, 0.86)",
		daylight: "rgba(255, 255, 255, 0.86)",
	},
};

type Signal =
	| "holds"
	| "fails"
	| "waits"
	| "runs"
	| "notRun"
	| "unmanaged"
	| "added"
	| "removed"
	| "changed"
	| "selected";

export const MARKS: Readonly<
	Record<
		Signal,
		{
			mark: string;
			means: string;
			colour: ColourToken;
			bar?: "solid" | "dotted" | "double";
		}
	>
> = {
	holds: { mark: "●", means: "holds", colour: "blue" },
	fails: { mark: "▲", means: "fails", colour: "red" },
	waits: { mark: "◇", means: "waits", colour: "ink" },
	runs: { mark: "▷", means: "runs", colour: "ink" },
	notRun: { mark: "○", means: "not run", colour: "low-vis" },
	unmanaged: { mark: "╱", means: "unmanaged", colour: "hatch" },
	added: { mark: "+", means: "added", colour: "blue", bar: "solid" },
	removed: { mark: "−", means: "removed", colour: "red", bar: "dotted" },
	changed: { mark: "~", means: "changed", colour: "bright", bar: "double" },
	selected: { mark: "▌", means: "selected", colour: "bright" },
};

export const TYPE = {
	mono: 'ui-monospace, "SF Mono", SFMono-Regular, "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace',
	sans: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
	size: { label: 10.5, data: 12, prose: 13, panelTitle: 15, viewTitle: 20 },
	label: { tracking: "0.14em", case: "uppercase", colour: "low-vis" },
	digits: "tabular-nums",
} as const;

export const ANGLE = 60;

const radians = (ANGLE * Math.PI) / 180;
const rise = 8;
const pitch = 7;
const tooth = 8;

export const SHAPE = {
	seam: 1,
	chamfer: { rise, run: rise / Math.tan(radians) },
	reticle: { tick: 9, stroke: 1 },
	hatch: {
		stroke: 1.5,
		pitch,
		gradient: 180 - ANGLE,
		tile: {
			width: pitch / Math.sin(radians),
			height: pitch / Math.cos(radians),
		},
	},
	trailingEdge: {
		width: tooth,
		depth: (tooth / 2) * Math.tan(radians),
	},
	canopy: { blur: 8, border: 1 },
} as const;

export const MOTION = { settleMs: 600 } as const;

export function cssVariables(theme: Theme): string[] {
	return (Object.keys(COLOURS) as ColourToken[]).map(
		(token) => `--${token}: ${COLOURS[token][theme]};`,
	);
}

export function tokensCss(): string {
	return [
		":root {",
		...cssVariables("night").map((line) => `\t${line}`),
		"}",
		"@media (prefers-color-scheme: light) {",
		"\t:root {",
		...cssVariables("daylight").map((line) => `\t\t${line}`),
		"\t}",
		"}",
		"",
	].join("\n");
}
