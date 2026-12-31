import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import { briefingNamed, briefingsHolding } from "./new-project.js";
import { readTemplates, templateDirectory } from "./templates.js";
import { type WriteResult, writeTree } from "./write.js";

export const WAYS_OF_WORKING = place("docs");

export const CLAUDE = "CLAUDE.md";

export const READ_ORDER_HEADING = "## Read in this order";

export type AddWaysOfWorkingResult = WriteResult & {
	readOrder: string[] | undefined;
	briefing: string;
};

export function waysOfWorkingFiles(): Record<string, string> {
	const templates = readTemplates(
		join(templateDirectory("project"), WAYS_OF_WORKING),
	);
	const files: Record<string, string> = {};
	for (const [path, text] of Object.entries(templates)) {
		files[`${WAYS_OF_WORKING}/${path}`] = text;
	}
	return files;
}

export function readOrderSection(): string[] {
	const lines = readFileSync(
		join(templateDirectory("project"), CLAUDE),
		"utf8",
	).split("\n");
	const start = lines.indexOf(READ_ORDER_HEADING);
	const end = lines.findIndex((line, i) => i > start && line === "---");
	if (start < 0 || end < 0) {
		throw new Error(
			`templates/project/${CLAUDE}: no "${READ_ORDER_HEADING}" section ended by ---`,
		);
	}
	const section = lines.slice(start, end);
	while (section.at(-1) === "") section.pop();
	return section;
}

export function addWaysOfWorking(root: string): AddWaysOfWorkingResult {
	if (!existsSync(root) || !statSync(root).isDirectory()) {
		throw new Error(`the root "${root}" is not a directory`);
	}
	const section = readOrderSection();
	const result = writeTree(root, waysOfWorkingFiles());
	const present = briefingsHolding(root, READ_ORDER_HEADING).length > 0;
	return {
		...result,
		readOrder: present ? undefined : section,
		briefing: briefingNamed(root),
	};
}
