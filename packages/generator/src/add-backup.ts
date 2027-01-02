import { existsSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import { addCommand, commandPlan } from "./add-command.js";
import {
	type AddFlowOptions,
	addFlowOf,
	type FlowInsertion,
	type FlowShape,
	planFlowOf,
} from "./add-flow.js";
import {
	composerKeyTaken,
	DECLARATION,
	type Formatting,
	MODULES,
	moduleFiles,
	moduleInsertions,
	ruleLacking,
	serverProblem,
} from "./add-module.js";
import { SERVER_INDEX } from "./add-surface.js";
import {
	copiesEraser,
	ERASE_AGAIN,
	erasing,
	FILES_MODULE,
	TEST_SUPPORT,
} from "./erasers.js";
import {
	BRIEFING_ANCHOR,
	briefingNamed,
	briefingPath,
	ENV_FILE,
} from "./new-project.js";
import { registrationFile } from "./registration.js";
import { readTemplates, templateDirectory } from "./templates.js";
import { type Variable, withVariables } from "./variables.js";
import {
	by,
	checkAnchors,
	insertAtAnchor,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const COMMAND = "add backup";

export const BACKUP_MODULE = "Backup";

const DIRECTORY = `${MODULES}/${BACKUP_MODULE}`;
const GATEWAY = `../../modules/${BACKUP_MODULE}/gateways/backup.ts`;

export const DEVELOPMENT_BACKUP_KEY = "a-development-backup-key-no-secret";

const COMMANDS = ["take", "list", "restore"] as const;

const FLOW: FlowShape = {
	command: COMMAND,
	files: () => ({}),
	imports: [],
	records: false,
	offered: false,
};

const SETTINGS = [
	'export const BACKUP = Config.String("BACKUP").pipe(Config.withDefault("store"));',
	'export const BACKUP_KEY = Config.Redacted("BACKUP_KEY").pipe(',
	"\tinDevelopment(",
	`\t\tConfig.succeed(Redacted.make("${DEVELOPMENT_BACKUP_KEY}")),`,
	"\t),",
	");",
	"export const BACKUP_KEY_BEFORE = Config.option(",
	'\tConfig.Redacted("BACKUP_KEY_BEFORE"),',
	");",
];

const VARIABLES: readonly Variable[] = [
	{
		name: "BACKUP_KEY",
		lines: [
			"# What each copy of the database is sealed by (psytogen add backup): 32",
			"# characters or more, as openssl rand -base64 32 prints. Keep it outside the",
			"# host too, where you keep passwords: no copy opens without it. The server",
			"# refuses to start in production without one of your own.",
			`BACKUP_KEY=${DEVELOPMENT_BACKUP_KEY}`,
		],
	},
	{
		name: "BACKUP_KEY_BEFORE",
		lines: [
			"# Only after a change of BACKUP_KEY, the one before it: it opens the copies it",
			"# sealed and seals none (pnpm psytogen project-backup --help says how long).",
			"# BACKUP_KEY_BEFORE=",
		],
	},
];

const HEALTH: Served = { anchor: "facts", key: by.property("health") };
const READY: Served = { anchor: "start", key: by.called("requireBackup") };

const insertions = (root: string): PlannedInsertion[] => [
	...moduleInsertions(BACKUP_MODULE),
	{
		file: ENV_FILE,
		anchor: "config",
		lines: SETTINGS,
		key: by.declared("BACKUP_KEY"),
	},
	{
		file: `${DIRECTORY}/registration.ts`,
		anchor: "facts",
		lines: ['standing: ["Backup.schedule"],'],
		key: by.property("standing"),
	},
	{
		file: `${DIRECTORY}/registration.ts`,
		anchor: "registration-imports",
		lines: ['import { copiesLate } from "./gateways/backup.ts";'],
		key: by.imported(["copiesLate"], "./gateways/backup.ts"),
		usedBy: [HEALTH],
	},
	{
		file: `${DIRECTORY}/registration.ts`,
		anchor: HEALTH.anchor,
		lines: ['health: { "Backup.copies": copiesLate },'],
		key: HEALTH.key,
	},
	{
		file: SERVER_INDEX,
		anchor: "start-imports",
		lines: [`import { requireBackup } from "${GATEWAY}";`],
		key: by.imported(["requireBackup"], GATEWAY),
		usedBy: [READY],
	},
	{
		file: SERVER_INDEX,
		anchor: READY.anchor,
		lines: ["await requireBackup();"],
		key: READY.key,
	},
	{
		file: briefingPath(root) ?? briefingNamed(root),
		anchor: BRIEFING_ANCHOR,
		lines: ["- Backups: `pnpm psytogen project-backup --help`."],
	},
];

function backupFiles(formatting: Formatting): Record<string, string> {
	const files = {
		...moduleFiles(BACKUP_MODULE, formatting),
		...registrationFile(BACKUP_MODULE),
		[`${DIRECTORY}/flows.ts`]: readTemplates(templateDirectory("flow"))[
			"module/flows.ts"
		] as string,
	};
	for (const [path, text] of Object.entries(
		readTemplates(templateDirectory("backup")),
	)) {
		const [part, ...within] = path.split("/");
		const under =
			part === "test"
				? place("integrated")
				: part === "support"
					? TEST_SUPPORT
					: DIRECTORY;
		files[`${under}/${within.join("/")}`] = text;
	}
	return files;
}

export function addBackup(
	root: string,
	options: Formatting & Pick<AddFlowOptions, "flow" | "runtime">,
): WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
	dependencies?: string[];
} {
	const { flow, runtime, ...formatting } = options;
	const at = (path: string) => join(root, ...path.split("/"));
	const refused = (why: string) =>
		new Error(`${COMMAND} is refused, nothing written: ${why}`);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`${COMMAND} needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const lacking = serverProblem(root, COMMAND);
	if (lacking !== undefined) throw new Error(lacking);
	if (!existsSync(at(`${MODULES}/${FILES_MODULE}/objects.ts`))) {
		throw refused(
			"a copy is kept in the project's file store, and this project has none: run psytogen add files first",
		);
	}
	const reader = readerOf(COMMAND, root);
	const taken =
		ruleLacking(reader, BACKUP_MODULE, "mayBackUp") ??
		composerKeyTaken(reader, BACKUP_MODULE);
	if (taken !== undefined) throw refused(taken);

	const erases = erasing(root);
	const eraser = copiesEraser();
	const files = {
		...backupFiles(formatting),
		...(erases ? eraser.files : {}),
	};
	const schedule: AddFlowOptions = {
		module: BACKUP_MODULE,
		name: "schedule",
		startOnly: true,
		flow,
		runtime,
		...formatting,
	};
	const command = (name: string) => ({
		...formatting,
		module: BACKUP_MODULE,
		name,
		offers: name,
		add: COMMAND,
	});
	planFlowOf(root, schedule, FLOW, files);
	const unbriefed = (i: { anchor: string }) =>
		i.anchor === BRIEFING_ANCHOR && briefingPath(root) === undefined;
	const planned = wantedOf<PlannedInsertion>(reader, [
		...insertions(root),
		...(erases ? eraser.insertions : []),
	]);
	checkAnchors(
		COMMAND,
		root,
		files,
		planned.filter((i) => !unbriefed(i)),
	);
	const offered = [
		...COMMANDS.map(command),
		...(erases ? [{ ...formatting, ...ERASE_AGAIN, add: COMMAND }] : []),
	];
	for (const each of offered) commandPlan(root, each, files);

	const result = writeTree(root, files);
	const made = planned.map((i): FlowInsertion => {
		const { lines, ...shown } = shownOf(i);
		return {
			...shown,
			lines: typeof lines === "string" ? [lines] : [...lines],
			outcome: unbriefed(i)
				? "absent"
				: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key, i.follows),
		};
	});
	const scheduled = addFlowOf(root, schedule, FLOW);
	const commands = offered.map((each) => addCommand(root, each));
	const parts = [result, scheduled, ...commands];
	const written = [...new Set(parts.flatMap((each) => each.written))].sort();
	return withVariables(
		root,
		{
			written,
			skipped: [...new Set(parts.flatMap((each) => each.skipped))]
				.filter((path) => !written.includes(path))
				.sort(),
			insertions: [
				...made,
				...scheduled.insertions,
				...commands.flatMap((each) => each.insertions),
			],
			byHand: [
				...new Set(commands.flatMap((each) => each.byHand)),
				...(result.written.length === 0
					? []
					: [
							"before the next deploy set BACKUP_KEY on the host, your own and kept outside it too, or the server does not start: pnpm psytogen project-backup --help",
						]),
			],
			...(scheduled.dependencies === undefined
				? {}
				: { dependencies: scheduled.dependencies }),
		},
		VARIABLES,
	);
}
