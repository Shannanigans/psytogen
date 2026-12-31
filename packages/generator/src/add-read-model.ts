import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	DECLARATION_FILES,
	place,
	READ_MODEL_PROJECTIONS,
} from "@psytogen/mapper";
import {
	type AddCommandOptions,
	commandPlan,
	withCommand,
} from "./add-command.js";
import { needsEntity, samplesFor, samplesOf } from "./add-entity.js";
import {
	type FlowInsertion,
	importKey,
	importTaken,
	readInsertions,
	WORKER,
} from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	modulesOf,
	routerKey,
	UNFORMATTED,
} from "./add-module.js";
import { serviceAlias, servicePath, serviceTestPath } from "./add-service.js";
import {
	builderOf,
	declaration,
	MODULE_ROUTER,
	offerImports,
	procedureLines,
	ROUTER_TRPC,
} from "./add-surface.js";
import {
	BRIEFING_ANCHOR,
	briefingNamed,
	briefingPath,
	FLOWS_PROVIDER,
} from "./new-project.js";
import {
	MODELS_ANCHOR,
	migrationStamp,
	readModelMigration,
	readModelModel,
	SCHEMA_FILE,
	snake,
	tableProblem,
} from "./prisma.js";
import {
	compositionInsertions,
	registrationFile,
	registrationOf,
} from "./registration.js";
import { ASK, HOOKS, ROLES_FROM_MODULE } from "./roles.js";
import {
	importLines,
	readTemplates,
	substitute,
	templateDirectory,
} from "./templates.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	insertAtAnchor,
	joinedImports,
	type KeyReader,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	sortImports,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export const READ_MODEL_KINDS = [
	"inline",
	"after",
	"on-read",
	"snapshot",
] as const;

export type ReadModelKind = (typeof READ_MODEL_KINDS)[number];

export const REBUILD = `${FLOWS_PROVIDER}/rebuild.ts`;

export const ERASED = "backend/test/erased.ts";

const REBUILD_SERVICE = "rebuild";

const LISTED: readonly ReadModelKind[] = ["inline", "after"];

const listingOf = (name: string): string => `${name}List`;

const listedIn = (name: string): Served => ({
	anchor: "procedures",
	key: by.property(listingOf(name), MODULE_ROUTER),
});

const NAME_MAX = 18;

const NAME_MIN = 3;

const NAME_BOUNDS = `a read model name is ${NAME_MIN} to ${NAME_MAX}`;

const NO_WORKER =
	"add read-model needs the flow worker, which keeps a read model's facts: add a flow first (psytogen add flow <Module>.<name>)";

export type AddReadModelOptions = Formatting & {
	module: string;
	name: string;
	from?: string | undefined;
	kept?: readonly string[] | undefined;
	tables?: string | undefined;
	now?: Date | undefined;
};

export type AddReadModelResult = WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
};

export function readModelOptionsProblem(
	options: AddReadModelOptions,
): string | undefined {
	const problem = moduleNameProblem(options.module, options);
	if (problem !== undefined) return problem;
	if (!/^[a-z][A-Za-z0-9]*$/.test(options.name)) {
		return `the read model name "${options.name}" must start with a lower-case letter and hold only letters and digits`;
	}
	const bounded = options.formatted !== true;
	if (bounded && options.name.length > NAME_MAX) {
		return `the read model name "${options.name}" is longer than ${NAME_MAX} characters (${NAME_BOUNDS}): a line generated with it would pass the project's 80 columns, which its lint refuses${UNFORMATTED}`;
	}
	if (bounded && options.name.length < NAME_MIN) {
		return `the read model name "${options.name}" is shorter than ${NAME_MIN} characters (${NAME_BOUNDS}): a line generated across several with it would fit the project's 80 columns as one, which its lint refuses${UNFORMATTED}`;
	}
	if (options.from === undefined) {
		return "add read-model needs --from <Entity>: the entity whose facts the read model derives from";
	}
	const kept = options.kept ?? [];
	if (kept.length === 0) {
		return "add read-model needs --kept inline, after, on-read or snapshot";
	}
	for (const way of kept) {
		if (!(READ_MODEL_KINDS as readonly string[]).includes(way)) {
			return `--kept must be inline, after, on-read or snapshot; got "${way}"`;
		}
	}
	if (kept.length > 1) {
		return "one --kept per command; a second way of keeping a read model is a hand edit of its kept";
	}
	if (options.tables !== undefined && kept[0] === "on-read") {
		return "--tables does not apply to --kept on-read: an on-read read model keeps no table";
	}
	if (options.tables?.includes(",") === true) {
		return "--tables names one table: one table per read model from this command";
	}
	if (kept[0] === "on-read") return undefined;
	return tableProblem(options.tables ?? snake(options.name), false);
}

export type ReadModelFilesOptions = {
	module: string;
	name: string;
	entity: string;
	kept: ReadModelKind;
	table: string;
};

export function readModelFiles(
	options: ReadModelFilesOptions,
): Record<string, string> {
	const { module, name, entity, kept, table } = options;
	const templates = readTemplates(templateDirectory("read-model"));
	const values = {
		Module: module,
		name,
		Name: `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`,
		Entity: entity,
		table,
	};
	const directory = `${MODULES}/${module}`;
	const files: Record<string, string> = {
		[`${directory}/readModels.ts`]: templates["module/readModels.ts"] as string,
		[`${directory}/${READ_MODEL_PROJECTIONS}/${name}.test.ts`]: substitute(
			templates[`${kept}/readModel.test.ts`] as string,
			values,
		),
		[`${directory}/${READ_MODEL_PROJECTIONS}/${name}.ts`]: substitute(
			templates[`${kept}/readModel.ts`] as string,
			values,
		),
		...(kept === "on-read"
			? {}
			: {
					[`backend/test/integrated/${module}.${name}.test.ts`]: substitute(
						templates[`${kept}/integrated.test.ts`] as string,
						values,
					),
					[`backend/test/integrated/${module}.${name}.rebuild.test.ts`]:
						substitute(templates[`${kept}/rebuild.test.ts`] as string, values),
					[ERASED]: templates["provider/erased.ts"] as string,
					[`backend/test/integrated/${module}.erased.test.ts`]: substitute(
						templates["provider/erased.test.ts"] as string,
						values,
					),
					[REBUILD]: templates["provider/rebuild.ts"] as string,
					...registrationFile(module),
				}),
	};
	return Object.fromEntries(
		Object.entries(files).map(([path, text]) => [path, sortImports(text)]),
	);
}

export function readModelBullet(): string[] {
	return [
		"- Read models: each in `backend/src/modules/<Module>/readModels/`, written by `psytogen add",
		"  read-model <Module>.<name> --from <Entity> --kept inline|after|on-read|snapshot`, declared in",
		"  the module's `readModels.ts`. A stored one's table is its model in",
		"  `backend/prisma/schema.prisma`; a column added there is mapped in `row`. Deploy the code first,",
		"  then rebuild it through its module's service `rebuild`, which the command `pnpm command",
		'  <key>.rebuild \'{"name":"<name>"}\'` offers. No foreign key joins a read model\'s row to a',
		"  table outside the read model.",
		"  Detail: `pnpm psytogen project-read-models --help`.",
	];
}

export function entityDeclared(
	reader: KeyReader,
	module: string,
	entity: string,
): boolean {
	return reader
		.declarations(`${MODULES}/${module}/entities.ts`)
		.some(
			(each) =>
				each.callee === "defineEntity" && each.fields.get("name") === entity,
		);
}

export function readModelHeldElsewhere(
	root: string,
	reader: KeyReader,
	module: string,
	name: string,
): string | undefined {
	for (const each of modulesOf(root)) {
		for (const file of DECLARATION_FILES) {
			const path = `${MODULES}/${each}/${file}`;
			for (const declared of reader.declarations(path)) {
				const held = declared.fields.get("name");
				const holder = declared.fields.get("module");
				const other = typeof holder === "string" ? holder : each;
				if (
					declared.callee === "defineReadModel" &&
					typeof held === "string" &&
					held.toLowerCase() === name.toLowerCase() &&
					(other !== module || held !== name)
				) {
					return `the module ${other} already has a read model "${held}" (${path})`;
				}
			}
		}
	}
	return undefined;
}

function declarationOf(
	module: string,
	name: string,
	entity: string,
	kept: ReadModelKind,
	table: string,
): string[] {
	const stored = kept !== "on-read";
	return [
		`export const ${name}ReadModel = psytogen.defineReadModel({`,
		`\tname: "${name}",`,
		`\tmodule: "${module}",`,
		`\tfrom: ["${entity}"],`,
		`\tkept: ["${kept}"],`,
		`\ttables: [${stored ? `"${table}"` : ""}],`,
		...(stored ? [`\trebuild: "${registrationOf(module)}",`] : []),
		"});",
	];
}

export function addReadModel(
	root: string,
	options: AddReadModelOptions,
): AddReadModelResult {
	const problem = readModelOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name } = options;
	const entity = options.from as string;
	const kept = (options.kept as readonly string[])[0] as ReadModelKind;
	const stored = kept !== "on-read";
	const listed = LISTED.includes(kept);
	const table = options.tables ?? snake(name);
	const at = (path: string) => join(root, ...path.split("/"));
	const reader = readerOf("add read-model", root);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add read-model needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!existsSync(at(`${directory}/module.ts`))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	needsEntity(root, "add read-model", module);
	const entities = `${directory}/entities.ts`;
	if (!entityDeclared(reader, module, entity)) {
		throw new Error(
			`the entity "${entity}" is not declared in ${entities}: a read model derives from its module's own entity`,
		);
	}
	const elsewhere = readModelHeldElsewhere(root, reader, module, name);
	if (elsewhere !== undefined) {
		throw new Error(`${elsewhere}; choose another name`);
	}
	if (stored) {
		const tableIssue = tableProblem(table, existsSync(at(HOOKS)));
		if (tableIssue !== undefined) throw new Error(tableIssue);
	}
	const declarations = `${directory}/readModels.ts`;
	const identifier = `${name}ReadModel`;
	if (stored) {
		for (const other of reader.declarations(declarations)) {
			const tables = other.fields.get("tables");
			if (
				other.identifier !== identifier &&
				other.callee === "defineReadModel" &&
				Array.isArray(tables) &&
				tables.includes(table)
			) {
				throw new Error(
					`the table "${table}" is already kept in ${declarations} by another read model`,
				);
			}
		}
	}
	if (kept !== "inline" && !existsSync(at(WORKER))) throw new Error(NO_WORKER);
	const block = declarationOf(module, name, entity, kept, table);
	const Name = `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
	const own = reader.declaration(declarations, identifier);
	if (own !== undefined) {
		const tables = own.fields.get("tables");
		const why =
			fieldsDiffer(declarations, own, { name, module, kept: [kept] }) ??
			(!stored ||
			(Array.isArray(tables) && tables.length > 0 && tables[0] === table)
				? undefined
				: `${declarations} declares ${identifier} with the table ${Array.isArray(tables) && tables.length > 0 ? `"${tables[0]}"` : "none"}, not "${table}"`);
		if (why !== undefined) {
			throw new Error(`the read model name "${name}" is refused: ${why}`);
		}
	}
	const schema = stored ? reader.models(SCHEMA_FILE) : [];
	const modelHeld = schema.some((model) => model.name === Name);
	if (modelHeld && own === undefined) {
		throw new Error(
			`the read model name "${name}" is refused: ${SCHEMA_FILE} already holds the model ${Name}`,
		);
	}
	if (stored && !modelHeld && schema.some((model) => model.table === table)) {
		throw new Error(
			`the table "${table}" is refused: a model of ${SCHEMA_FILE} already maps it`,
		);
	}
	const registration = registrationOf(module);
	const repository = `${directory}/repository.ts`;
	const imported =
		kept === "inline"
			? [`project${Name}`, `rebuild${Name}`]
			: kept === "after"
				? [`follow${Name}`, `rebuild${Name}`]
				: [`rebuild${Name}`];
	const source = `./${READ_MODEL_PROJECTIONS}/${name}.ts`;
	if (stored) {
		for (const each of imported) {
			const taken = importTaken(reader, registration, each, source);
			if (taken !== undefined) {
				throw new Error(
					`the read model name "${name}" is refused: "${each}" in ${registration} is taken by ${taken}`,
				);
			}
		}
	}
	const auth = existsSync(at(HOOKS));
	const listing = listingOf(name);
	const router = `${directory}/router.ts`;
	const surfaces = `${directory}/surfaces.ts`;
	const listKey = listedIn(name);
	if (listed && own === undefined) {
		const holder = existsSync(at(servicePath(module, listing)))
			? servicePath(module, listing)
			: reader.has(router, listKey.anchor, listKey.key)
				? router
				: reader.declaration(surfaces, `${listing}Surface`) !== undefined
					? surfaces
					: undefined;
		if (holder !== undefined) {
			throw new Error(
				`the read model name "${name}" is refused: ${holder} already holds ${listing}, the service listing it`,
			);
		}
	}
	const migration = place("migration", {
		migration: `${migrationStamp(options.now ?? new Date())}_${table}`,
	});
	const samples = samplesFor(
		root,
		"add read-model",
		module,
		existsSync(at(samplesOf(module))),
	);
	const files = {
		...samples.files,
		...readModelFiles({ module, name, entity, kept, table }),
		...(stored && !modelHeld ? { [migration]: readModelMigration(table) } : {}),
		...(stored ? rebuildService(module, auth) : {}),
		...(listed
			? listFiles(module, name, entity, auth, existsSync(at(surfaces)))
			: {}),
	};
	const briefing = briefingPath(root);
	const projected: Served = {
		anchor: "projections",
		key: by.element(`project${Name}`),
	};
	const followed: Served = {
		anchor: "followers",
		key: by.element(`follow${Name}`),
	};
	const rebuilt = rebuildEntry(name);
	const planned: (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] = [
		{
			file: declarations,
			anchor: "read-model-declarations",
			lines: block,
			key: by.declared(identifier),
		},
		...(stored
			? [
					{
						file: `${directory}/module.ts`,
						anchor: "module-tables",
						lines: [`"${table}",`],
						key: by.element(table),
					},
					{
						file: registration,
						anchor: "derived-tables",
						lines: [`"${table}",`],
						key: by.element(table),
					},
					{
						file: SCHEMA_FILE,
						anchor: MODELS_ANCHOR,
						lines: readModelModel(Name, table),
						key: by.model(Name),
					},
					...readInsertions(module, reader.text(repository), ["Held", "next"]),
				]
			: []),
		...(stored
			? [
					{
						file: registration,
						anchor: "registration-imports",
						lines: importLines(imported, source),
						key: by.imported(imported, source),
						usedBy: [
							...(kept === "inline" ? [projected] : []),
							...(kept === "after" ? [followed] : []),
							rebuilt,
						],
					},
				]
			: []),
		...(kept === "inline"
			? [
					{
						file: registration,
						anchor: "projections",
						lines: [`project${Name},`],
						key: projected.key,
					},
				]
			: []),
		...(kept === "after"
			? [
					{
						file: registration,
						anchor: "followers",
						lines: [`follow${Name},`],
						key: followed.key,
					},
				]
			: []),
		...(stored
			? [
					...rebuildInsertions(registration, name, `"${table}"`),
					...rulesNamed(
						`${directory}/rule.ts`,
						reader.text(`${directory}/rule.ts`),
						auth,
						listed ? ["mayRebuild", "mayListAll"] : ["mayRebuild"],
					),
					rebuildRule(`${directory}/rule.ts`, auth),
					...compositionInsertions(module),
				]
			: []),
		...(listed ? listInsertions(module, name, auth, reader.text(router)) : []),
		{
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: readModelBullet(),
		},
	];
	const wanted = wantedOf(reader, planned);
	checkAnchors(
		"add read-model",
		root,
		files,
		wanted.filter(
			(i) => !(i.anchor === BRIEFING_ANCHOR && briefing === undefined),
		),
	);
	if (stored)
		checkRebuildCommand("add read-model", root, module, options, files);
	const result = writeTree(root, files);
	const insertions: FlowInsertion[] = wanted.map((insertion) => ({
		...shownOf(insertion),
		outcome:
			insertion.anchor === BRIEFING_ANCHOR && briefing === undefined
				? "absent"
				: insertion.anchor === MODELS_ANCHOR && modelHeld
					? "present"
					: insertAtAnchor(
							at(insertion.file),
							insertion.anchor,
							insertion.lines,
							insertion.key,
						),
	}));
	const run =
		stored && !modelHeld
			? [
					`run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the model ${Name} written into ${SCHEMA_FILE}: the client gains its type, and its table ${table} is created from the migration written beside it`,
					...(kept === "inline"
						? [
								`run pnpm command ${routerKey(module)}.rebuild '{"name":"${name}"}'${existsSync(at(HOOKS)) ? " --as <an admin's user id>" : ""} after db:deploy on a database that already holds ${entity}'s facts: an inline read model folds only the facts appended after it, and the rebuild folds each entity's row from all of its facts`,
							]
						: []),
				]
			: [];
	const done = {
		...result,
		insertions,
		byHand: [...samples.byHand, ...run],
	};
	return stored
		? withRebuildCommand("add read-model", root, module, options, done)
		: done;
}

export function rebuildEntry(name: string): Served {
	return { anchor: "rebuilds", key: by.property(name) };
}

export function rebuildInsertions(
	registration: string,
	name: string,
	table: string,
): (PlannedInsertion & { lines: string[] })[] {
	const Name = `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
	const entry = rebuildEntry(name);
	const rebuildOf: Served = {
		anchor: "repositories",
		key: by.declared("rebuildOf"),
	};
	return [
		{
			file: registration,
			anchor: "rebuilds",
			lines: [
				`${name}: {`,
				`\t...rebuild${Name},`,
				'\tclear(sql: PostgresStore["sql"], ids) {',
				`\t\treturn sql\`DELETE FROM ${table} WHERE \${sql.in("id", ids)}\`;`,
				"\t},",
				"},",
			],
			key: entry.key,
		},
		{
			file: registration,
			anchor: "registration-imports",
			lines: [
				'import { type PostgresStore, repository } from "@psytogen/flow";',
			],
			key: by.imported(["PostgresStore", "repository"], "@psytogen/flow"),
			usedBy: [entry, rebuildOf],
		},
		{
			file: registration,
			anchor: "registration-imports",
			lines: ['import { rebuildIn } from "../Journal/rebuild.ts";'],
			key: by.imported(["rebuildIn"], "../Journal/rebuild.ts"),
			usedBy: [rebuildOf],
		},
		{
			file: registration,
			anchor: "repositories",
			lines: [
				"",
				"export const rebuildOf = repository((name: string) =>",
				"\trebuildIn(rebuilds, name),",
				");",
			],
			key: rebuildOf.key,
		},
	];
}

function adminRule(
	file: string,
	auth: boolean,
	may: string,
	refused: string,
	words: {
		readonly reason: string;
		readonly next: string;
	},
): PlannedInsertion & { lines: string[] } {
	return {
		file,
		anchor: "rules",
		lines: [
			"",
			`export const ${may} = rule(${auth ? "hasRole(ADMIN)" : "anyone"});`,
			"",
			`export const ${refused} = {`,
			`\treason: ${JSON.stringify(auth ? words.reason : "you may not do this")},`,
			`\tnext: ${JSON.stringify(auth ? words.next : ASK)},`,
			"};",
		],
		key: by.declared(may),
	};
}

function rulesNamed(
	file: string,
	held: string | undefined,
	auth: boolean,
	rules: readonly string[],
): (PlannedInsertion & { lines: string[] })[] {
	const asked = rules.map(
		(name): Served => ({ anchor: "rules", key: by.declared(name) }),
	);
	return [
		...(auth
			? joinedImports(
					file,
					held,
					"role-imports",
					[["ADMIN", asked]],
					ROLES_FROM_MODULE,
				)
			: []),
		...joinedImports(
			file,
			held,
			"rule-imports",
			[auth ? "hasRole" : "anyone", "rule"].map((name) => [name, asked]),
			"@psytogen/flow",
		),
	];
}

export const rebuildRule = (file: string, auth: boolean) =>
	adminRule(file, auth, "mayRebuild", "REBUILD_REFUSED", {
		reason: "rebuilding a read model is for an admin",
		next: "run it as an admin",
	});

export function rebuildService(
	module: string,
	auth: boolean,
): Record<string, string> {
	const templates = readTemplates(templateDirectory("read-model"));
	return {
		[servicePath(module, REBUILD_SERVICE)]: templates[
			"service/rebuild.ts"
		] as string,
		...(auth
			? {
					[serviceTestPath(module, REBUILD_SERVICE)]: templates[
						"service/rebuild.test.ts"
					] as string,
				}
			: {}),
	};
}

function listFiles(
	module: string,
	name: string,
	entity: string,
	auth: boolean,
	held: boolean,
): Record<string, string> {
	const templates = readTemplates(templateDirectory("read-model"));
	const values = {
		name,
		Name: `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`,
		Entity: entity,
	};
	const listing = listingOf(name);
	return {
		[servicePath(module, listing)]: substitute(
			templates["service/list.ts"] as string,
			values,
		),
		...(auth
			? {
					[serviceTestPath(module, listing)]: substitute(
						templates["service/list.test.ts"] as string,
						values,
					),
				}
			: {}),
		...(held
			? {}
			: {
					[`${MODULES}/${module}/surfaces.ts`]: readTemplates(
						templateDirectory("surface"),
					)["surfaces.ts"] as string,
				}),
	};
}

const listRule = (file: string, auth: boolean) =>
	adminRule(file, auth, "mayListAll", "LIST_ALL_REFUSED", {
		reason: "listing every row of a read model is for an admin",
		next: "call it as an admin",
	});

function listInsertions(
	module: string,
	name: string,
	auth: boolean,
	held: string | undefined,
): (PlannedInsertion & { lines: string[] })[] {
	const directory = `${MODULES}/${module}`;
	const router = `${directory}/router.ts`;
	const listing = listingOf(name);
	const listed = listedIn(name);
	const alias = serviceAlias(module, listing);
	const builder = builderOf(auth ? "signed-in" : "anyone");
	const imported = `import { ${listing} as ${alias} } from "./services/${listing}.ts";`;
	return [
		listRule(`${directory}/rule.ts`, auth),
		{
			file: router,
			anchor: "builder-imports",
			lines: [`${builder},`],
			key: by.imported([builder], ROUTER_TRPC),
			usedBy: [listed],
		},
		...offerImports(router, held, [["serve", [listed]]]),
		{
			file: router,
			anchor: "imports",
			lines: [imported],
			key: importKey(imported),
			usedBy: [listed],
		},
		{
			file: router,
			anchor: "procedures",
			lines: procedureLines(listing, builder, alias, "query"),
			key: listed.key,
		},
		{
			file: `${directory}/surfaces.ts`,
			anchor: "surfaces",
			lines: declaration(listing, {
				surface: `${routerKey(module)}.${listing}`,
				module,
				binding: "trpc",
			}),
			key: by.declared(`${listing}Surface`),
		},
	];
}

const rebuildCommand = (
	add: string,
	module: string,
	formatting: Formatting,
): AddCommandOptions => ({
	formatted: formatting.formatted,
	module,
	name: REBUILD_SERVICE,
	offers: REBUILD_SERVICE,
	add,
});

export function checkRebuildCommand(
	add: string,
	root: string,
	module: string,
	formatting: Formatting,
	pending: Readonly<Record<string, string>>,
): void {
	commandPlan(root, rebuildCommand(add, module, formatting), pending);
}

export function withRebuildCommand<
	T extends WriteResult & { insertions: FlowInsertion[]; byHand: string[] },
>(
	add: string,
	root: string,
	module: string,
	formatting: Formatting,
	done: T,
): T {
	return withCommand(root, rebuildCommand(add, module, formatting), done);
}
