import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	UNFORMATTED,
} from "./add-module.js";
import { servicePath, serviceTestPath } from "./add-service.js";
import { erasing, tableEraser } from "./erasers.js";
import {
	MODELS_ANCHOR,
	migrationStamp,
	prismaModel,
	SCHEMA_FILE,
	snake,
	tableMigration,
	tableProblem,
	tableShape,
} from "./prisma.js";
import { ASK, HOOKS, ROLES_FROM_MODULE, roleConstant } from "./roles.js";
import {
	fittedLines,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import {
	by,
	checkAnchors,
	type InsertOutcome,
	insertAtAnchor,
	joinedImport,
	joinedImports,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const NAME_MIN = 3;
const NAME_MAX = 18;
const TABLE_LINE_MAX = 24;
const NAME_BOUNDS = `a name is ${NAME_MIN} to ${NAME_MAX}`;

export type AddTableOptions = Formatting & {
	module: string;
	name: string;
	now?: Date | undefined;
};

export type AddTableResult = WriteResult & {
	insertions: {
		file: string;
		anchor: string;
		lines: readonly string[];
		outcome: InsertOutcome;
	}[];
};

export function tableOptionsProblem(
	options: AddTableOptions,
): string | undefined {
	const problem = moduleNameProblem(options.module, options);
	if (problem !== undefined) return problem;
	if (!/^[a-z][A-Za-z0-9]*$/.test(options.name)) {
		return `the name "${options.name}" must start with a lower-case letter and hold only letters and digits`;
	}
	const bounded = options.formatted !== true;
	if (bounded && options.name.length > NAME_MAX) {
		return `the name "${options.name}" is longer than ${NAME_MAX} characters (${NAME_BOUNDS}): a line generated with it would pass the project's 80 columns, which its lint refuses${UNFORMATTED}`;
	}
	if (bounded && options.name.length < NAME_MIN) {
		return `the name "${options.name}" is shorter than ${NAME_MIN} characters (${NAME_BOUNDS}): a line generated across several with it would fit the project's 80 columns as one, which its lint refuses${UNFORMATTED}`;
	}
	const table = snake(options.name);
	if (bounded && table.length > TABLE_LINE_MAX) {
		return `the table name "${table}" is longer than ${TABLE_LINE_MAX} characters: a line generated with it would pass the project's 80 columns, which its lint refuses${UNFORMATTED}`;
	}
	return tableProblem(table, false);
}

const capitalise = (name: string): string =>
	`${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;

const breaks = (
	Name: string,
	table: string,
	constant: string,
): { line: string; broken: readonly string[] }[] => {
	const ruleImport = `import { ADD_${constant}_REFUSED, mayAdd${Name} } from "../rule.ts";`;
	const refuse = `\t\t\t\treturn yield* refuse(ADD_${constant}_REFUSED.reason, ADD_${constant}_REFUSED.next);`;
	const readSig = `\t(id: string): Effect.Effect<${Name} | undefined, never, JournalStore> =>`;
	const insertSig = `\t(rows: ReadonlyArray<${Name}>): Effect.Effect<void, never, Writes> =>`;
	const queryLine = `\t\t\t\t(sql) => sql<${Name}>\`SELECT id, text, by FROM "${table}" WHERE id = \${id}\`,`;
	const stage = `\t\tstageStatement((sql) => sql\`INSERT INTO "${table}" \${sql.insert(rows)}\`, HELD),`;
	const added = `\t\t\t\t\tEffect.result(runService(add${Name}, { id, text }, caller, store));`;
	const read = `\t\t\t\t\tread${Name}(id).pipe(Effect.provideService(JournalStore, store));`;
	return [
		{
			line: ruleImport,
			broken: [
				"import {",
				`\tADD_${constant}_REFUSED,`,
				`\tmayAdd${Name},`,
				'} from "../rule.ts";',
			],
		},
		{
			line: refuse,
			broken: [
				"\t\t\t\treturn yield* refuse(",
				`\t\t\t\t\tADD_${constant}_REFUSED.reason,`,
				`\t\t\t\t\tADD_${constant}_REFUSED.next,`,
				"\t\t\t\t);",
			],
		},
		{
			line: readSig,
			broken: [
				"\t(",
				"\t\tid: string,",
				`\t): Effect.Effect<${Name} | undefined, never, JournalStore> =>`,
			],
		},
		{
			line: insertSig,
			broken: [
				"\t(",
				`\t\trows: ReadonlyArray<${Name}>,`,
				"\t): Effect.Effect<void, never, Writes> =>",
			],
		},
		{
			line: queryLine,
			broken: [
				"\t\t\t\t(sql) =>",
				`\t\t\t\t\tsql<${Name}>\`SELECT id, text, by FROM "${table}" WHERE id = \${id}\`,`,
			],
		},
		{
			line: stage,
			broken: [
				"\t\tstageStatement(",
				`\t\t\t(sql) => sql\`INSERT INTO "${table}" \${sql.insert(rows)}\`,`,
				"\t\t\tHELD,",
				"\t\t),",
			],
		},
		{
			line: added,
			broken: [
				"\t\t\t\t\tEffect.result(",
				`\t\t\t\t\t\trunService(add${Name}, { id, text }, caller, store),`,
				"\t\t\t\t\t);",
			],
		},
		{
			line: read,
			broken: [
				`\t\t\t\t\tread${Name}(id).pipe(`,
				"\t\t\t\t\t\tEffect.provideService(JournalStore, store),",
				"\t\t\t\t\t);",
			],
		},
	];
};

const ruleLines = (
	Name: string,
	table: string,
	constant: string,
	auth: boolean,
): string[] =>
	auth
		? [
				"",
				`export const mayAdd${Name} = rule(hasRole(ADMIN));`,
				"",
				`export const ADD_${constant}_REFUSED = {`,
				`\treason: "adding a row to the table ${table} is for an admin",`,
				'\tnext: "run it as an admin",',
				"};",
			]
		: [
				"",
				`export const mayAdd${Name} = rule(anyone);`,
				"",
				`export const ADD_${constant}_REFUSED = {`,
				'\treason: "you may not add this",',
				`\tnext: "${ASK}",`,
				"};",
			];

const tableFiles = (
	module: string,
	name: string,
	Name: string,
	table: string,
	constant: string,
	auth: boolean,
): Record<string, string> => {
	const templates = readTemplates(templateDirectory("table"));
	const values = { Module: module, Name, name, table, NAME: constant };
	const statements = breaks(Name, table, constant);
	const render = (path: string): string =>
		fittedLines(substitute(templates[path] as string, values), statements);
	const directory = `${MODULES}/${module}`;
	return {
		[`${directory}/tables/${name}.ts`]: render("table.ts"),
		[servicePath(module, `add${Name}`)]: render("service.ts"),
		...(auth
			? { [serviceTestPath(module, `add${Name}`)]: render("service.test.ts") }
			: {}),
		[`backend/test/integrated/${module}.${name}.test.ts`]: render(
			auth ? "auth/integrated.test.ts" : "integrated.test.ts",
		),
	};
};

export function addTable(
	root: string,
	options: AddTableOptions,
): AddTableResult {
	const problem = tableOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name } = options;
	const table = snake(name);
	const Name = capitalise(name);
	const constant = roleConstant(name);
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add table needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!existsSync(at(`${directory}/module.ts`))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	const rules = `${directory}/rule.ts`;
	if (!existsSync(at(rules))) {
		throw new Error(
			`add table needs ${rules}, where who may add a row is asked`,
		);
	}
	const auth = existsSync(at(HOOKS));
	const tableIssue = tableProblem(table, auth);
	if (tableIssue !== undefined) throw new Error(tableIssue);
	const reader = readerOf("add table", root);
	const schema = reader.models(SCHEMA_FILE);
	const tableFile = `${directory}/tables/${name}.ts`;
	const modelHeld = schema.some((model) => model.name === Name);
	if (modelHeld && !existsSync(at(tableFile))) {
		throw new Error(
			`the name "${name}" is refused: ${SCHEMA_FILE} already holds the model ${Name} and ${tableFile} is absent`,
		);
	}
	if (schema.some((model) => model.table === table && model.name !== Name)) {
		throw new Error(
			`the table "${table}" is refused: a model of ${SCHEMA_FILE} already maps it`,
		);
	}
	const migration = `backend/prisma/migrations/${migrationStamp(options.now ?? new Date())}_${table}/migration.sql`;
	const own = tableFiles(module, name, Name, table, constant, auth);
	const eraser = erasing(root)
		? tableEraser(
				module,
				name,
				reader.text(tableFile) ?? own[tableFile] ?? "",
				modelHeld ? schema : [{ name: Name, table }],
			)
		: { files: {}, insertions: [], byHand: [] };
	const files = {
		...own,
		...eraser.files,
		...(modelHeld ? {} : { [migration]: tableMigration(tableShape(table)) }),
	};
	const held = reader.text(rules);
	const asked: Served = {
		anchor: "rules",
		key: by.declared(`mayAdd${Name}`),
	};
	const words = auth ? ["hasRole", "rule"] : ["anyone", "rule"];
	const planned: PlannedInsertion[] = [
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: [...prismaModel(Name, tableShape(table)), ""],
			key: by.model(Name),
		},
		{
			file: `${directory}/module.ts`,
			anchor: "module-tables",
			lines: [`"${table}",`],
			key: by.element(table),
		},
		...(auth
			? [
					{
						file: rules,
						...joinedImport(held, "role-imports", "ADMIN", ROLES_FROM_MODULE),
						usedBy: [asked],
					},
				]
			: []),
		...joinedImports(
			rules,
			held,
			"rule-imports",
			words.map((word) => [word, [asked]] as const),
			"@psytogen/flow",
		),
		{
			file: rules,
			anchor: "rules",
			lines: ruleLines(Name, table, constant, auth),
			key: asked.key,
		},
		...eraser.insertions,
	];
	const wanted = wantedOf(reader, planned);
	checkAnchors("add table", root, files, wanted);
	const result = writeTree(root, files);
	const insertions = wanted.map((insertion) => {
		const shown = shownOf(insertion);
		return {
			file: shown.file,
			anchor: shown.anchor,
			lines: typeof shown.lines === "string" ? [shown.lines] : shown.lines,
			outcome: insertAtAnchor(
				at(insertion.file),
				insertion.anchor,
				insertion.lines,
				insertion.key,
			),
		};
	});
	return { ...result, insertions };
}
