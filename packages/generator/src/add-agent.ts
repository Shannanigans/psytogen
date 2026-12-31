import { existsSync } from "node:fs";
import { join } from "node:path";
import { place, READ_FIELDS } from "@psytogen/mapper";
import { commandPlan, withCommand } from "./add-command.js";
import { entityFiles, samplesOf } from "./add-entity.js";
import { withFilesTaken } from "./add-files.js";
import {
	entityReads,
	type FlowInsertion,
	importKey,
	readInsertions,
	WORKER,
} from "./add-flow.js";
import {
	composerKeyTaken,
	DECLARATION,
	MODULES,
	markedByAddModule,
	moduleFiles,
	moduleInsertions,
} from "./add-module.js";
import {
	checkRebuildCommand,
	REBUILD,
	readModelFiles,
	readModelHeldElsewhere,
	rebuildEntry,
	rebuildInsertions,
	rebuildService,
	withRebuildCommand,
} from "./add-read-model.js";
import { serviceAlias } from "./add-service.js";
import {
	declaration,
	MODULE_ROUTER,
	offerImports,
	olderFormProblem,
	procedureLines,
	ROUTER_TRPC,
} from "./add-surface.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { MODELS_ANCHOR, migrationStamp, SCHEMA_FILE } from "./prisma.js";
import { factsInsertions, registrationOf } from "./registration.js";
import {
	HOOKS,
	ROLES,
	roleConstant,
	roleHeld,
	roleInsertions,
	roleNameProblem,
} from "./roles.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	insertAtAnchor,
	type KeyReader,
	linesOf,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export const AGENT_MODULE = "Agent";

const DIRECTORY = `${MODULES}/${AGENT_MODULE}`;

const MODULE_FILE = `${DIRECTORY}/module.ts`;
const FACTS_FILE = `${DIRECTORY}/facts.ts`;
const ROUTER = `${DIRECTORY}/router.ts`;
const SURFACES = `${DIRECTORY}/surfaces.ts`;
const READ_MODELS = `${DIRECTORY}/readModels.ts`;
const RULE = `${DIRECTORY}/rule.ts`;
const REPOSITORY = `${DIRECTORY}/repository.ts`;

const CONFIGURATION = `${DIRECTORY}/configuration.ts`;

const REGISTRATION = registrationOf(AGENT_MODULE);

const INTEGRATED = place("integrated");

const MODELS = [
	{ model: "Agents", table: "agents" },
	{ model: "AgentTools", table: "agent_tools" },
	{ model: "AgentDelegates", table: "agent_delegates" },
] as const;

const LIST_COMMAND = {
	module: AGENT_MODULE,
	name: "list",
	offers: "list",
	add: "add agent",
} as const;

const CONFIGURE_COMMAND = {
	module: AGENT_MODULE,
	name: "configure",
	template: "agent",
	add: "add agent",
} as const;

const DEFAULT_ACCESS = "role:admin";

const BUILDER = "protectedProcedure";

export type AddAgentOptions = {
	access?: string | undefined;
	now?: Date | undefined;
};

export type AddAgentResult = WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
};

export function agentAccessProblem(access: string): string | undefined {
	if (access === "signed-in") return undefined;
	if (access.startsWith("role:")) {
		return roleNameProblem(access.slice("role:".length));
	}
	return `--access for add agent must be signed-in or role:<name>; got "${access}" (an agent's configuration is an admin's to record)`;
}

function heldAccess(reader: KeyReader): string | undefined {
	const held =
		/^export const admits = rule\((signedIn|hasRole\(([A-Z][A-Z0-9_]*)\))\);?$/m.exec(
			reader.text(RULE) ?? "",
		);
	if (held === null) return undefined;
	if (held[1] === "signedIn") return "signed-in";
	const named = held[2];
	const role =
		named === undefined ? undefined : roleHeld(named, reader.text(ROLES) ?? "");
	return role === undefined ? undefined : `role:${role}`;
}

export const SIGNED_IN_WARNING =
	"any signed-in user may configure and retire agents: --access signed-in";

export function roleLine(role: string): string {
	return `give a user the role ${role} with pnpm command auth.provision role <email> ${role}, run again with the id it shows (psytogen add provisioning writes it): the agents' procedures answer the role ${role} alone`;
}

export function agentBullet(): string[] {
	return [
		"- Agents: which agents exist and how each is configured are data an admin records, never code:",
		"  the module `Agent` (`backend/src/modules/Agent/`), written once by `psytogen add agent`.",
		"  Detail: `pnpm psytogen project-agents --help`.",
	];
}

function agentSet(): Record<string, string> {
	return readTemplates(templateDirectory("agent"));
}

export function agentModels(): string[] {
	const schema = agentSet()["prisma/schema.prisma"] as string;
	return [...linesOf(schema.replace(/\n$/, "")), ""];
}

export function agentFiles(options: {
	access: string;
	now: Date;
	migration: boolean;
}): Record<string, string> {
	const role = options.access.startsWith("role:")
		? options.access.slice("role:".length)
		: "";
	const set = agentSet();
	const files: Record<string, string> = Object.fromEntries(
		Object.entries({
			...moduleFiles(AGENT_MODULE),
			...entityFiles(AGENT_MODULE),
		}).filter(
			([path]) =>
				path !== samplesOf(AGENT_MODULE) && path !== `${DIRECTORY}/rule.ts`,
		),
	);
	for (const [path, text] of Object.entries(set)) {
		const [part, ...rest] = path.split("/");
		const within = rest.join("/");
		if (part === "module") {
			const chosen =
				role === "" && within === "rule.ts"
					? (set["signed-in/rule.ts"] as string)
					: text;
			const named = role === "" ? "" : roleConstant(role);
			const written = substitute(chosen, {
				role,
				ROLE: named,
				held: `\${${named}}`,
			});
			files[`${DIRECTORY}/${within}`] =
				within === "rule.ts" && named !== "" && named !== "ADMIN"
					? written.replace(
							`\t${named},\n`,
							["ADMIN", named]
								.sort()
								.map((each) => `\t${each},\n`)
								.join(""),
						)
					: written;
		} else if (part === "test") {
			files[`${INTEGRATED}/${within}`] = text;
		}
	}
	const flow = readTemplates(templateDirectory("flow"));
	for (const each of [
		"facts.test.ts",
		"services/get.ts",
		"services/follow.ts",
	]) {
		files[`${DIRECTORY}/${each}`] = substitute(
			flow[`module/${each}`] as string,
			{ Module: AGENT_MODULE },
		);
	}
	files[SURFACES] = readTemplates(templateDirectory("surface"))[
		"surfaces.ts"
	] as string;
	const stored = readModelFiles({
		module: AGENT_MODULE,
		name: "agents",
		entity: AGENT_MODULE,
		kept: "inline",
		table: "agents",
	});
	for (const path of [READ_MODELS, REBUILD]) {
		files[path] = stored[path] as string;
	}
	Object.assign(files, rebuildService(AGENT_MODULE, true));
	if (options.migration) {
		const stamp = migrationStamp(options.now);
		files[place("migration", { migration: `${stamp}_agents` })] = set[
			"prisma/migration.sql"
		] as string;
	}
	return files;
}

function adminBlocks(): { key: string; lines: string[] }[] {
	return [
		["configure", "mutation"],
		["retire", "mutation"],
		["list", "query"],
	].map(([key, kind]) => ({
		key: key as string,
		lines: procedureLines(
			key as string,
			BUILDER,
			serviceAlias(AGENT_MODULE, key as string),
			kind as string,
		),
	}));
}

const serviceImport = (name: string): string =>
	`import { ${name} as ${serviceAlias(AGENT_MODULE, name)} } from "./services/${name}.ts";`;

function readModelDeclaration(): string[] {
	return [
		"export const agentsReadModel = psytogen.defineReadModel({",
		'\tname: "agents",',
		`\tmodule: "${AGENT_MODULE}",`,
		`\tfrom: ["${AGENT_MODULE}"],`,
		'\tkept: ["inline"],',
		`\ttables: [${MODELS.map((m) => `"${m.table}"`).join(", ")}],`,
		`\trebuild: "${REGISTRATION}",`,
		"});",
	];
}

export function addAgent(
	root: string,
	options: AddAgentOptions = {},
): AddAgentResult {
	const given = options.access ?? DEFAULT_ACCESS;
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add agent needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	if (!existsSync(at(HOOKS))) {
		throw new Error(
			`add agent is refused, nothing written: this project was written with --no-auth (no ${HOOKS}); an agent's configuration records the user who made it`,
		);
	}
	if (!existsSync(at(WORKER))) {
		throw new Error(
			"add agent needs the flow worker, which keeps the agents' read model: add a flow first (psytogen add flow <Module>.<name>)",
		);
	}
	const accessProblem = agentAccessProblem(given);
	if (accessProblem !== undefined) throw new Error(accessProblem);

	const refused = (why: string) =>
		new Error(`add agent is refused, nothing written: ${why}`);
	const reader = readerOf("add agent", root);
	const held = heldAccess(reader);
	const access = options.access === undefined ? (held ?? given) : given;
	const schema = reader.models(SCHEMA_FILE);
	const modelHeld = schema.some((model) => model.name === MODELS[0].model);
	const files = agentFiles({
		access,
		now: options.now ?? new Date(),
		migration: !modelHeld,
	});
	const moduleText = reader.text(MODULE_FILE);
	if (moduleText !== undefined && !markedByAddModule(moduleText)) {
		throw refused(`${MODULE_FILE} is there, and add agent did not write it`);
	}
	if (
		reader.text(FACTS_FILE) !== undefined &&
		!["AgentConfigured", "AgentRetired"].every((kind) =>
			reader.called(FACTS_FILE, "Literal").includes(kind),
		)
	) {
		throw refused(
			`${FACTS_FILE} is there without the facts AgentConfigured and AgentRetired (as add entity Agent writes it)`,
		);
	}
	if (moduleText !== undefined && reader.text(FACTS_FILE) === undefined) {
		throw refused(
			`${MODULE_FILE} is there with no entity (as add module Agent writes it), and add agent writes the module Agent whole`,
		);
	}
	const taken = composerKeyTaken(reader, AGENT_MODULE);
	if (taken !== undefined) throw refused(taken);
	const own = reader.text(CONFIGURATION) !== undefined;
	const notOwn = (file: string, held: string) =>
		refused(
			`${file} already holds ${held}, and there is no ${CONFIGURATION}; add agent did not write it`,
		);
	const reads = entityReads(AGENT_MODULE, BUILDER);
	const procedures = [
		...adminBlocks(),
		{ key: "get", lines: reads.get },
		{ key: "follow", lines: reads.follow },
	].map((each) => ({
		...each,
		served: {
			anchor: "procedures",
			key: by.property(each.key, MODULE_ROUTER),
		} satisfies Served,
	}));
	const theirs = ["get", "follow"];
	if (!own) {
		for (const { key, served } of procedures) {
			if (
				!theirs.includes(key) &&
				reader.has(ROUTER, served.anchor, served.key)
			) {
				throw notOwn(ROUTER, key);
			}
		}
	} else if (
		options.access !== undefined &&
		reader.text(RULE) !== undefined &&
		held !== options.access
	) {
		throw refused(
			`${RULE} admits the agents ${held === undefined ? "by a rule of its own" : `as ${held}`}, and --access ${options.access} names another; the file is the project's and is never rewritten: change its admits by hand, or run add agent without --access`,
		);
	}
	const surface = (name: string) => ({
		name,
		identifier: `${name}Surface`,
		lines: declaration(name, {
			surface: `agent.${name}`,
			module: AGENT_MODULE,
			binding: "trpc",
		}),
	});
	const declarations = [
		surface("configure"),
		surface("retire"),
		surface("list"),
		{ name: "get", identifier: "getSurface", lines: reads.getDeclared },
		{
			name: "follow",
			identifier: "followSurface",
			lines: reads.followDeclared,
		},
	];
	for (const { name, identifier } of declarations) {
		const found = reader.declaration(SURFACES, identifier);
		if (found === undefined) continue;
		if (!own && !theirs.includes(name)) throw notOwn(SURFACES, identifier);
		const why =
			olderFormProblem(
				SURFACES,
				identifier,
				READ_FIELDS.surface.filter((field) => found.fields.has(field)),
			) ??
			fieldsDiffer(SURFACES, found, {
				name: `agent.${name}`,
				module: AGENT_MODULE,
			});
		if (why !== undefined) throw refused(why);
	}
	const readModel = readModelDeclaration();
	const readModelFound = reader.declaration(READ_MODELS, "agentsReadModel");
	if (readModelFound !== undefined) {
		if (!own) throw notOwn(READ_MODELS, "agentsReadModel");
		const why = fieldsDiffer(READ_MODELS, readModelFound, {
			name: "agents",
			module: AGENT_MODULE,
		});
		if (why !== undefined) throw refused(why);
	}
	const elsewhere = readModelHeldElsewhere(
		root,
		reader,
		AGENT_MODULE,
		"agents",
	);
	if (elsewhere !== undefined) {
		throw refused(
			`${elsewhere}, the name the agents' read model takes; rename that read model`,
		);
	}
	for (const { model, table } of MODELS) {
		const held = schema.some((each) => each.name === model);
		if (held && readModelFound === undefined) {
			throw refused(`${SCHEMA_FILE} already holds the model ${model}`);
		}
		if (!held && schema.some((each) => each.table === table)) {
			throw refused(
				`a model of ${SCHEMA_FILE} already maps the table ${table}`,
			);
		}
	}
	const role = access.startsWith("role:")
		? access.slice("role:".length)
		: undefined;
	const briefing = briefingPath(root);
	const served = (key: string) =>
		procedures.find((each) => each.key === key)?.served as Served;
	const projected: Served = {
		anchor: "projections",
		key: by.element("projectAgents"),
	};
	const rebuilt = rebuildEntry("agents");
	const routerImport = (line: string, usedBy: readonly string[]) => ({
		file: ROUTER,
		anchor: "imports",
		lines: [line],
		key: importKey(line),
		usedBy: usedBy.map(served),
	});
	const planned: (Omit<FlowInsertion, "outcome"> & PlannedInsertion)[] = [
		...moduleInsertions(AGENT_MODULE).map((insertion) => ({
			...insertion,
			lines: [...insertion.lines],
		})),
		...MODELS.map(({ table }) => ({
			file: MODULE_FILE,
			anchor: "module-tables",
			lines: [`"${table}",`],
			key: by.element(table),
		})),
		...(role === undefined ? [] : roleInsertions(role)),
		{
			file: ROUTER,
			anchor: "builder-imports",
			lines: [`${BUILDER},`],
			key: by.imported([BUILDER], ROUTER_TRPC),
			usedBy: procedures.map((each) => each.served),
		},
		...offerImports(ROUTER, reader.text(ROUTER), [
			["serve", ["configure", "retire", "list", "get"].map(served)],
			["serveStream", [served("follow")]],
		]),
		routerImport(serviceImport("configure"), ["configure"]),
		routerImport(reads.followImport, ["follow"]),
		routerImport(reads.getImport, ["get"]),
		routerImport(serviceImport("list"), ["list"]),
		routerImport(serviceImport("retire"), ["retire"]),
		...procedures.map(({ lines, served: each }) => ({
			file: ROUTER,
			anchor: "procedures",
			lines,
			key: each.key,
		})),
		...declarations.map(({ identifier, lines }) => ({
			file: SURFACES,
			anchor: "surfaces",
			lines,
			key: by.declared(identifier),
		})),
		...readInsertions(
			AGENT_MODULE,
			reader.text(REPOSITORY) ?? files[REPOSITORY],
			["ownerOf", "watch", "Held", "next"],
		),
		{
			file: READ_MODELS,
			anchor: "read-model-declarations",
			lines: readModel,
			key: by.declared("agentsReadModel"),
		},
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: agentModels(),
			key: by.model(...MODELS.map(({ model }) => model)),
		},
		{
			file: REGISTRATION,
			anchor: "derived-tables",
			lines: [`"${MODELS[0].table}",`],
			key: by.element(MODELS[0].table),
		},
		{
			file: REGISTRATION,
			anchor: "registration-imports",
			lines: [
				'import { projectAgents, rebuildAgents } from "./readModels/agents.ts";',
			],
			key: by.imported(
				["projectAgents", "rebuildAgents"],
				"./readModels/agents.ts",
			),
			usedBy: [projected, rebuilt],
		},
		{
			file: REGISTRATION,
			anchor: "projections",
			lines: ["projectAgents,"],
			key: projected.key,
		},
		...rebuildInsertions(REGISTRATION, "agents", MODELS[0].table),
		...factsInsertions(AGENT_MODULE),
		{
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: agentBullet(),
		},
	];
	const wanted = wantedOf(reader, planned);
	checkAnchors(
		"add agent",
		root,
		files,
		wanted.filter(
			(i) => !(i.anchor === BRIEFING_ANCHOR && briefing === undefined),
		),
	);
	checkRebuildCommand("add agent", root, AGENT_MODULE, {}, files);
	commandPlan(root, LIST_COMMAND, files);
	commandPlan(root, CONFIGURE_COMMAND, files);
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
	const byHand = [
		...(modelHeld
			? []
			: [
					`run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the models ${MODELS[0].model}, ${MODELS[1].model} and ${MODELS[2].model} written into ${SCHEMA_FILE}: the client gains their types, and their tables ${MODELS[0].table}, ${MODELS[1].table} and ${MODELS[2].table} are created from the migration written beside it`,
				]),
		...(role !== undefined && result.written.includes(MODULE_FILE)
			? [roleLine(role)]
			: []),
		...(access === "signed-in" ? [SIGNED_IN_WARNING] : []),
	];
	return withFilesTaken(
		"add agent",
		root,
		withCommand(
			root,
			CONFIGURE_COMMAND,
			withCommand(
				root,
				LIST_COMMAND,
				withRebuildCommand(
					"add agent",
					root,
					AGENT_MODULE,
					{},
					{
						...result,
						insertions,
						byHand,
					},
				),
			),
		),
	);
}
