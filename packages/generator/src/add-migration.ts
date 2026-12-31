import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type FlowInsertion, flowNameProblem } from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
} from "./add-module.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	insertAtAnchor,
	readerOf,
	shownOf,
	Unparsable,
	versionOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export type AddMigrationOptions = Formatting & {
	module: string;
	flow: string;
	from: string | undefined;
};

export type AddMigrationResult = WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
};

export function fromProblem(from: string | undefined): string | undefined {
	if (from === undefined) {
		return "add migration needs --from <version>, the older version its instances were started at";
	}
	return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(from)
		? undefined
		: `--from ${JSON.stringify(from)} is no version add migration names a file by: letters, digits, ".", "_" and "-", a letter or a digit first`;
}

const identifierOf = (from: string): string =>
	`from${from.charAt(0).toUpperCase()}${from.slice(1).replace(/[^A-Za-z0-9]/g, "_")}`;

function versionIn(text: string, path: string): string | undefined {
	try {
		return versionOf(text, path);
	} catch (error) {
		if (error instanceof Unparsable) return undefined;
		throw error;
	}
}

export function addMigration(
	root: string,
	options: AddMigrationOptions,
): AddMigrationResult {
	const { module, flow } = options;
	const problem =
		moduleNameProblem(module, options) ??
		flowNameProblem(flow, options) ??
		fromProblem(options.from);
	if (problem !== undefined) throw new Error(problem);
	const from = options.from as string;
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add migration needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!existsSync(at(`${directory}/module.ts`))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	const file = `${directory}/flows/${flow}.ts`;
	if (!existsSync(at(file))) {
		throw new Error(
			`the flow "${flow}" is not in module ${module}: no ${file} (add it with psytogen add flow ${module}.${flow})`,
		);
	}
	const text = readFileSync(at(file), "utf8");
	const refused = (why: string) =>
		new Error(`the migration from "${from}" is refused: ${why}`);
	if (versionIn(text, file) === from) {
		throw refused(
			`${module}.${flow} is at version "${from}"; change version in ${file} first`,
		);
	}

	const named = `${flow}.from-${from}`;
	const beside = `${directory}/flows/${named}`;
	const identifier = identifierOf(from);
	const reader = readerOf("add migration", root);
	const entry = by.property(from);
	if (
		reader.has(file, "migrations", entry) &&
		!existsSync(at(`${beside}.ts`))
	) {
		throw refused(
			`${file} already states a migration from it, and there is no ${beside}.ts; add migration did not write it`,
		);
	}
	const other = reader
		.importsOf(file, identifier)
		.find((source) => source !== `./${named}.ts`);
	if (other !== undefined) {
		throw refused(`${file} already imports ${identifier} from ${other}`);
	}

	const values = { Module: module, flow, from, identifier };
	const templates = readTemplates(templateDirectory("migration"));
	const files = {
		[`${beside}.ts`]: substitute(templates["migration.ts"] as string, values),
		[`${beside}.test.ts`]: substitute(
			templates["migration.test.ts"] as string,
			values,
		),
	};
	const first = !existsSync(at(`${beside}.test.ts`));
	const key = /^[A-Za-z_]\w*$/.test(from) ? from : JSON.stringify(from);
	const insertions = wantedOf(reader, [
		{
			file,
			anchor: "imports",
			lines: [`import { ${identifier} } from "./${named}.ts";`],
			key: by.imported([identifier], `./${named}.ts`),
			usedBy: [{ anchor: "migrations", key: entry }],
		},
		{
			file,
			anchor: "migrations",
			lines: [`${key}: ${identifier},`],
			key: entry,
		},
	]);
	checkAnchors("add migration", root, files, insertions);
	const result = writeTree(root, files);
	return {
		...result,
		insertions: insertions.map((insertion) => ({
			...shownOf(insertion),
			outcome: insertAtAnchor(
				at(file),
				insertion.anchor,
				insertion.lines,
				insertion.key,
			),
		})),
		byHand: first
			? [
					`by hand: ${beside}.ts carries the input version "${from}" was started with as it stands; where the flow's input does not read it, psytogen migrate refuses, so write its transform there (pnpm psytogen project-upgrade --help)`,
					`by hand: ${beside}.test.ts is skipped, and shows nothing, until it has the history of an instance version "${from}" started: pnpm psytogen history <flow id> --out ${beside}.history.json`,
				]
			: [],
	};
}
