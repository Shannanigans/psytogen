import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RAILWAY_FILE, settingsNamed, stateSettings } from "./railway.js";
import { ENV_EXAMPLE, lineEnding, linesOf } from "./write.js";

export type Variable = {
	readonly name: string;
	readonly lines: readonly string[];
};

function assigns(text: string, name: string): boolean {
	const line = new RegExp(
		`^\\s*#?\\s*${name.replace(/[^A-Za-z0-9_]/g, "\\$&")}=`,
	);
	return linesOf(text).some((each) => line.test(each));
}

function addVariable(
	file: string,
	variable: Variable,
): "inserted" | "present" | "absent" {
	if (!existsSync(file) || !statSync(file).isFile()) return "absent";
	const text = readFileSync(file, "utf8");
	if (assigns(text, variable.name)) return "present";
	const ending = lineEnding(text);
	const lead = text === "" || /\r?\n$/.test(text) ? "" : ending;
	writeFileSync(
		file,
		`${text}${lead}${variable.lines.map((line) => `${line}${ending}`).join("")}`,
	);
	return "inserted";
}

export function withVariables<
	T extends { written: string[]; byHand?: string[] | undefined },
>(root: string, result: T, variables: readonly Variable[]): T {
	const example = join(root, ENV_EXAMPLE);
	const outcomes = variables.map((variable) => addVariable(example, variable));
	const absent = variables.filter((_, i) => outcomes[i] === "absent");
	const stated = stateSettings(
		root,
		settingsNamed(
			variables
				.filter((_, i) => outcomes[i] !== "present")
				.map(({ name }) => name),
		),
	);
	const byHand = [
		...(result.byHand ?? []),
		...(absent.length === 0
			? []
			: [
					`add by hand to ${ENV_EXAMPLE} (no such file):`,
					...absent.flatMap(({ lines }) => lines.map((line) => `  ${line}`)),
				]),
		...stated.byHand,
	];
	const added = [
		...(outcomes.includes("inserted") ? [ENV_EXAMPLE] : []),
		...(stated.written ? [RAILWAY_FILE] : []),
	].filter((path) => !result.written.includes(path));
	return {
		...result,
		written:
			added.length > 0 ? [...result.written, ...added].sort() : result.written,
		...(byHand.length > 0 ? { byHand } : {}),
	};
}
