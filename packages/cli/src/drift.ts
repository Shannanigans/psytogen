import { clean } from "./ansi.js";
import type { Terminal, TextOrJson } from "./inputs.js";
import { paintingOf } from "./mapping.js";
import type { RecipeCommand } from "./recipe.js";

export type Drift = {
	readonly recipe: {
		readonly commands: number;
		readonly writtenBy: readonly string[];
	};
	readonly replayedBy: string;
	readonly compared: number;
	readonly same: number;
	readonly changed: readonly string[];
	readonly absent: readonly string[];
	readonly kept?: string;
};

export function releasesOf(commands: readonly RecipeCommand[]): string[] {
	return [...new Set(commands.map((command) => command.release))];
}

export function driftText(
	drift: Drift,
	format: TextOrJson,
	terminal: Terminal,
): string {
	if (format === "json") return `${JSON.stringify(drift, null, 2)}\n`;
	const { paint, tty } = paintingOf(terminal);
	const shown = (path: string) => (tty ? clean(path) : path);
	const count = (label: string, n: number) =>
		`${paint(label, "label")} ${paint(String(n), "bright")}`;
	const list = (
		label: string,
		paths: readonly string[],
		tone: "changed" | "removed",
	) => [
		`${paint(`${label}:`, "label")} ${paint(String(paths.length), "bright")}`,
		...paths.map((path) => `  ${paint(shown(path), tone)}`),
	];
	return `${[
		`${paint("recipe:", "label")} ${drift.recipe.commands} commands, written by ${drift.recipe.writtenBy.map(shown).join(", ")} · replayed by ${shown(drift.replayedBy)}`,
		[
			count("compared", drift.compared),
			count("same", drift.same),
			count("changed", drift.changed.length),
			count("absent", drift.absent.length),
		].join(" · "),
		...list("changed", drift.changed, "changed"),
		...list("absent", drift.absent, "removed"),
		...(drift.kept === undefined
			? []
			: [`${paint("kept:", "label")} ${shown(drift.kept)}`]),
	].join("\n")}\n`;
}
