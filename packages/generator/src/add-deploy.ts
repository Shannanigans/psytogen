import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { addCommand, commandPlan } from "./add-command.js";
import type { FlowInsertion } from "./add-flow.js";
import {
	composerKeyTaken,
	type Formatting,
	MODULES,
	moduleFiles,
	moduleInsertions,
	ruleLacking,
	serverProblem,
} from "./add-module.js";
import {
	adapterFiles,
	adapterInsertions,
	adapterOptionsProblem,
	portPath,
} from "./add-port.js";
import {
	addToPackage,
	BACKEND_PACKAGE,
	makeDependency,
	packageProblem,
	projectNameOf,
	readBackendPackage,
} from "./backend-package.js";
import {
	BRIEFING_ANCHOR,
	briefingNamed,
	briefingPath,
	ENV_FILE,
} from "./new-project.js";
import {
	deployedSettings,
	RAILWAY_FILE,
	RAILWAY_PACKAGE,
	railwayText,
	stateSettings,
} from "./railway.js";
import { readTemplates, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	ENV_EXAMPLE,
	insertAtAnchor,
	type PlannedInsertion,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const COMMAND = "add deploy";
const ROOT_PACKAGE = "package.json";

export const DEPLOY_STEPS = "deploy/README.md";

export const PRE_DEPLOY = "deploy/pre-deploy.sh";

export const DEPLOY_MODULE = "Deploy";

export const DEPLOY_PORT = "deploy";

export const SUPPLIED_TARGET = "railway";

const DIRECTORY = `${MODULES}/${DEPLOY_MODULE}`;

const COMMANDS = ["prepare", "missing", "live", "logs", "shell"] as const;

const BULLET = [
	"- Deployment: `deploy/README.md`.",
	"  Detail: `pnpm psytogen project-deploy --help`.",
];

const targetOf = (name: string, formatting: Formatting = {}) => ({
	...formatting,
	module: DEPLOY_MODULE,
	port: DEPLOY_PORT,
	name,
});

export function targetProblem(name: string): string | undefined {
	const problem = adapterOptionsProblem(targetOf(name));
	return problem === undefined ? undefined : `--target: ${problem}`;
}

function moduleTree(formatting: Formatting): Record<string, string> {
	return {
		...moduleFiles(DEPLOY_MODULE, formatting),
		...under(DIRECTORY, readTemplates(templateDirectory("deploy-module"))),
	};
}

const under = (directory: string, files: Readonly<Record<string, string>>) =>
	Object.fromEntries(
		Object.entries(files).map(([path, text]) => [`${directory}/${path}`, text]),
	);

export function addDeploy(
	root: string,
	{ target, ...formatting }: Formatting & { target: string },
): WriteResult & { insertions: FlowInsertion[]; byHand: string[] } {
	const at = (path: string) => join(root, ...path.split("/"));
	const reader = readerOf(COMMAND, root);
	const taken =
		ruleLacking(reader, DEPLOY_MODULE, "mayDeploy") ??
		composerKeyTaken(reader, DEPLOY_MODULE);
	const problem =
		targetProblem(target) ??
		serverProblem(root, COMMAND) ??
		packageProblem(COMMAND, root, ROOT_PACKAGE) ??
		packageProblem(COMMAND, root, BACKEND_PACKAGE) ??
		(taken === undefined
			? undefined
			: `${COMMAND} is refused, nothing written: ${taken}`);
	if (problem !== undefined) throw new Error(problem);
	const supplied = target === SUPPLIED_TARGET;
	const example = at(ENV_EXAMPLE);
	const backend = readBackendPackage(root);
	const settings = deployedSettings(
		existsSync(example) ? readFileSync(example, "utf8") : "",
	);
	const railway = railwayText(
		(typeof backend === "object" && projectNameOf(backend)) || "app",
		settings,
	);
	const module = moduleTree(formatting);
	const adapter = targetOf(target, formatting);
	const directory = `${DIRECTORY}/adapters/${DEPLOY_PORT}/${target}`;
	const files = {
		...readTemplates(templateDirectory("deploy")),
		...module,
		...(supplied
			? {
					...under(
						directory,
						readTemplates(templateDirectory("deploy-railway")),
					),
					[RAILWAY_FILE]: railway,
				}
			: adapterFiles(
					adapter,
					reader.text(portPath(DEPLOY_MODULE, DEPLOY_PORT)) ??
						(module[portPath(DEPLOY_MODULE, DEPLOY_PORT)] as string),
				)),
	};
	const briefed = briefingPath(root) !== undefined;
	const chosen: PlannedInsertion = {
		file: ENV_FILE,
		anchor: "config",
		lines: [
			`export const DEPLOY = Config.String("DEPLOY").pipe(`,
			`\tConfig.withDefault("${target}"),`,
			");",
		],
		key: by.declared("DEPLOY"),
	};
	const planned = wantedOf<PlannedInsertion>(reader, [
		...moduleInsertions(DEPLOY_MODULE),
		chosen,
		...adapterInsertions(adapter),
		{
			file: briefingPath(root) ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: BULLET,
		},
	]);
	const unbriefed = (i: PlannedInsertion) =>
		i.anchor === BRIEFING_ANCHOR && !briefed;
	checkAnchors(
		COMMAND,
		root,
		files,
		planned.filter((i) => !unbriefed(i)),
	);
	const offered = COMMANDS.map((name) => ({
		...formatting,
		module: DEPLOY_MODULE,
		name,
		offers: name,
		add: COMMAND,
	}));
	for (const each of offered) commandPlan(root, each, files);

	const first = !existsSync(at(directory));
	const already = reader.has(ENV_FILE, "config", by.declared("DEPLOY"));
	const { written, skipped } = writeTree(root, files);
	const stated = stateSettings(root, supplied ? settings : {});
	const insertions = planned.map((i): FlowInsertion => {
		const { lines, ...shown } = shownOf(i);
		return {
			...shown,
			lines: typeof lines === "string" ? [lines] : [...lines],
			outcome: unbriefed(i)
				? "absent"
				: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key),
		};
	});
	const commands = offered.map((each) => addCommand(root, each));
	const shipped = makeDependency(root, ROOT_PACKAGE, "@psytogen/cli");
	const added = supplied
		? addToPackage(root, ROOT_PACKAGE, {
				dependencies: {},
				devDependencies: RAILWAY_PACKAGE,
				scripts: {},
			})
		: [];
	const changed = [
		...(shipped || added.length > 0 ? [ROOT_PACKAGE] : []),
		...(makeDependency(root, BACKEND_PACKAGE, "prisma")
			? [BACKEND_PACKAGE]
			: []),
	];
	const made = [
		...new Set([
			...written,
			...commands.flatMap((each) => each.written),
			...changed,
			...(stated.written ? [RAILWAY_FILE] : []),
		]),
	].sort();
	return {
		written: made,
		skipped: [
			...new Set([...skipped, ...commands.flatMap((each) => each.skipped)]),
		]
			.filter((path) => !made.includes(path))
			.sort(),
		insertions: [...insertions, ...commands.flatMap((each) => each.insertions)],
		byHand: [
			...new Set(commands.flatMap((each) => each.byHand)),
			...stated.byHand,
			...(changed.length === 0
				? []
				: [
						`run pnpm install, and commit pnpm-lock.yaml: ${changed.join(" and ")} changed`,
					]),
			...(first && !supplied
				? [
						`Psytogen supplies no provider "${target}", only ${SUPPLIED_TARGET}: write ${directory}/index.ts yourself, each member ${portPath(DEPLOY_MODULE, DEPLOY_PORT)} asks for; pnpm typecheck names those still missing`,
					]
				: []),
			...(first && already
				? [`to deploy by ${target}, make it DEPLOY's default in ${ENV_FILE}`]
				: []),
			...(first ? [`then follow ${DEPLOY_STEPS} from its top`] : []),
		],
	};
}
