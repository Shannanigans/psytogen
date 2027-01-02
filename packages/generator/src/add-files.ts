import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import type { FlowInsertion } from "./add-flow.js";
import {
	composerKeyTaken,
	DECLARATION,
	type Formatting,
	MODULES,
	markedByAddModule,
	moduleFiles,
	moduleInsertions,
	ruleLacking,
	serverProblem,
} from "./add-module.js";
import { APP, addSurface, SERVER_INDEX } from "./add-surface.js";
import { addBackendPackage, backendPackageProblem } from "./backend-package.js";
import { erasing, FILE_OPENED, FILES_MODULE, filesEraser } from "./erasers.js";
import { ENV_FILE } from "./new-project.js";
import { HOOKS } from "./roles.js";
import { readTemplates, templateDirectory } from "./templates.js";
import { type Variable, withVariables } from "./variables.js";
import {
	by,
	checkAnchors,
	holdsOnce,
	insertAtAnchor,
	listed,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	wantedOf,
	writeTree,
} from "./write.js";

const COMMAND = "add files";

export const S3_CLIENT_PACKAGE = "@aws-sdk/client-s3";
export const S3_CLIENT_VERSION = "3.1194.0";

export const GARAGE_IMAGE = "dxflrs/garage:v2.6.0";

export const DEVELOPMENT_STORE_KEY = "GK000000000000000000000001";
export const DEVELOPMENT_BUCKET = "files";
export const DEVELOPMENT_STORE_SECRET =
	"0000000000000000000000000000000000000000000000000000000000000001";

const COMPOSE = "compose.yaml";
const LIMITS = place("limits");
const OBJECTS_IMPORT = `../../modules/${FILES_MODULE}/objects.ts`;
const FILES_IMPORT = `../../modules/${FILES_MODULE}/files.ts`;

export const STORE_CONFIG = [
	'export const S3_ENDPOINT = Config.String("S3_ENDPOINT").pipe(',
	'\tinDevelopment(Config.succeed("http://127.0.0.1:3900")),',
	");",
	'export const S3_REGION = Config.String("S3_REGION").pipe(',
	'\tinDevelopment(Config.succeed("garage")),',
	");",
	'export const S3_BUCKET = Config.String("S3_BUCKET").pipe(',
	`\tinDevelopment(Config.succeed("${DEVELOPMENT_BUCKET}")),`,
	");",
	'export const S3_ACCESS_KEY_ID = Config.String("S3_ACCESS_KEY_ID").pipe(',
	`\tinDevelopment(Config.succeed("${DEVELOPMENT_STORE_KEY}")),`,
	");",
	"export const S3_SECRET_ACCESS_KEY = Config.Redacted(",
	'\t"S3_SECRET_ACCESS_KEY",',
	").pipe(",
	"\tinDevelopment(",
	"\t\tConfig.succeed(",
	"\t\t\tRedacted.make(",
	`\t\t\t\t"${DEVELOPMENT_STORE_SECRET}",`,
	"\t\t\t),",
	"\t\t),",
	"\t),",
	");",
];

export const FILE_LIMITS: Record<
	"MAX_FILE_BYTES" | "MOST_MESSAGE_FILES" | "FILE_TYPES",
	string[]
> = {
	MAX_FILE_BYTES: [
		"/**",
		" * The largest file a person may keep, in bytes. The server refuses a larger",
		" * upload 413 while it streams, holds a file whole while it checks and keeps",
		" * it, and a model call holds whole each file it sends, so this bounds all",
		" * three, and a file's read refuses a message naming more. Where add",
		" * agent-type ran, the worker refuses to start while this is more than its",
		" * MAX_ASK_FILE_BYTES, so the newest message's first file is always sent.",
		" * `NONE`: no file is refused for its size; an upload is bounded by the",
		" * server's own body limit, and a read still holds no more than its message",
		" * names.",
		" */",
		"export const MAX_FILE_BYTES = 10 * 1024 * 1024;",
		"",
	],
	MOST_MESSAGE_FILES: [
		"/**",
		" * The most files one message may name, each looked up in the store before",
		" * the message is sent; a message naming more is refused invalid. With",
		" * MAX_FILE_BYTES it bounds what one message adds to its conversation, of",
		" * which each model call sends the newest files within MAX_ASK_FILE_BYTES.",
		" * `NONE`: no message is refused for its count, and what bounds one is",
		" * MAX_SIGNAL_BYTES, some 500 references at 64 KiB.",
		" */",
		"export const MOST_MESSAGE_FILES = 10;",
		"",
	],
	FILE_TYPES: [
		"/**",
		" * The kinds of file a person may keep, each read from the file's first",
		" * bytes, never from its name or the type its sender claims. A kind added",
		" * here needs its signature in the Files module's objects.ts, which the",
		" * typecheck asks for.",
		" */",
		"export const FILE_TYPES = [",
		'\t"image/png",',
		'\t"image/jpeg",',
		'\t"image/webp",',
		'\t"application/pdf",',
		"] as const;",
		"",
	],
};

export const STORAGE_SERVICE = [
	"storage:",
	"  # The project's object store (Garage, one node), as S3_ENDPOINT names it",
	"  # from this machine; the containers reach it at http://storage:3900. Its",
	"  # bucket, key and secret are made at its first start from the .env this",
	"  # machine or the host keeps, the development ones while it sets none.",
	`  image: ${GARAGE_IMAGE}`,
	"  restart: unless-stopped",
	'  command: ["/garage", "server", "--single-node", "--default-bucket"]',
	"  environment:",
	`    GARAGE_DEFAULT_BUCKET: \${S3_BUCKET:-${DEVELOPMENT_BUCKET}}`,
	`    GARAGE_DEFAULT_ACCESS_KEY: \${S3_ACCESS_KEY_ID:-${DEVELOPMENT_STORE_KEY}}`,
	`    GARAGE_DEFAULT_SECRET_KEY: \${S3_SECRET_ACCESS_KEY:-${DEVELOPMENT_STORE_SECRET}}`,
	"  ports:",
	'    - "127.0.0.1:3900:3900"',
	"  volumes:",
	"    - ./storage/garage.toml:/etc/garage.toml:ro",
	"    - storage:/var/lib/garage",
];

export const STORE_VARIABLES: readonly Variable[] = [
	{
		name: "S3_ENDPOINT",
		lines: [
			"# The project's object store (compose's storage, psytogen add files): a",
			"# person's files are kept through the S3 API, read at each call. Production",
			"# sets each in the host's environment, its own key and secret; the server",
			"# refuses to start there on the development key.",
			"S3_ENDPOINT=http://127.0.0.1:3900",
		],
	},
	{ name: "S3_REGION", lines: ["S3_REGION=garage"] },
	{ name: "S3_BUCKET", lines: [`S3_BUCKET=${DEVELOPMENT_BUCKET}`] },
	{
		name: "S3_ACCESS_KEY_ID",
		lines: [`S3_ACCESS_KEY_ID=${DEVELOPMENT_STORE_KEY}`],
	},
	{
		name: "S3_SECRET_ACCESS_KEY",
		lines: [`S3_SECRET_ACCESS_KEY=${DEVELOPMENT_STORE_SECRET}`],
	},
];

const KEEPS = `${MODULES}/${FILES_MODULE}/files.ts`;
const BYTES_IMPORT = `../../modules/${FILES_MODULE}/bytes.ts`;
const HELD_IMPORT = `../../${FILES_MODULE}/services/held.ts`;
const TAKEN: Served = { anchor: "routes", key: by.called("takeFiles") };
const ROUTES = [
	{
		name: "upload",
		method: "post",
		path: "/api/files",
		access: "signed-in",
	},
	{
		name: FILE_OPENED,
		method: "get",
		path: "/api/files/:sha256",
		access: "anyone",
	},
] as const;

export function filesTaken(
	root: string,
	read: (path: string) => string | undefined,
): { files: Record<string, string>; insertions: PlannedInsertion[] } {
	const mark = "// psytogen:files";
	const sends = listed(root, MODULES).flatMap((module) => {
		const services = `${MODULES}/${module}/services`;
		return existsSync(join(root, services))
			? readdirSync(join(root, services))
					.filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
					.sort()
					.map((name) => `${services}/${name}`)
					.filter((file) => holdsOnce(read(file), mark))
			: [];
	});
	const panels = listed(root, "clients")
		.map((client) => `clients/${client}/src/ConversationPanel.tsx`)
		.filter((file) => holdsOnce(read(file), mark));
	const upload = readTemplates(templateDirectory("clients/shared/files"));
	const asked: Served = { anchor: "files", key: by.property("kept") };
	const given: Served = { anchor: "files", key: by.property("upload") };
	return {
		files: {
			...(sends.length === 0
				? {}
				: readTemplates(templateDirectory("files-sent"))),
			...Object.fromEntries(
				panels.map((panel) => [
					panel.replace(/ConversationPanel\.tsx$/, "upload.ts"),
					upload["upload.ts"] as string,
				]),
			),
		},
		insertions: [
			...sends.flatMap((file): PlannedInsertion[] => [
				{
					file,
					anchor: "imports",
					lines: [`import { held } from "${HELD_IMPORT}";`],
					key: by.imported(["held"], HELD_IMPORT),
					usedBy: [asked],
				},
				{
					file,
					anchor: asked.anchor,
					lines: ["kept: yield* held.run({ files: payload.files ?? [] }),"],
					key: asked.key,
				},
			]),
			...panels.flatMap((file): PlannedInsertion[] => [
				{
					file,
					anchor: "imports",
					lines: ['import { upload } from "./upload.ts";'],
					key: by.imported(["upload"], "./upload.ts"),
					usedBy: [given],
				},
				{ file, anchor: given.anchor, lines: ["upload,"], key: given.key },
			]),
		],
	};
}

export function withFilesTaken<
	T extends { written: string[]; insertions: FlowInsertion[] },
>(command: string, root: string, result: T): T {
	if (!existsSync(join(root, ...KEEPS.split("/")))) return result;
	const reader = readerOf(command, root);
	const takes = filesTaken(root, (path) => reader.text(path));
	const planned = wantedOf(reader, takes.insertions);
	checkAnchors(command, root, takes.files, planned);
	const written = writeTree(root, takes.files).written;
	return {
		...result,
		written: [...result.written, ...written],
		insertions: [
			...result.insertions,
			...planned.map((i) => {
				const { lines, ...shown } = shownOf(i);
				return {
					...shown,
					lines: typeof lines === "string" ? [lines] : [...lines],
					outcome: insertAtAnchor(
						join(root, ...i.file.split("/")),
						i.anchor,
						i.lines,
						i.key,
					),
				};
			}),
		],
	};
}

const CHECKED: Served = { anchor: "start", key: by.called("objectStore") };
const GIVEN: Served = { anchor: "worker", key: by.property("files") };

function insertions(root: string): PlannedInsertion[] {
	return [
		...moduleInsertions(FILES_MODULE),
		...(erasing(root) ? filesEraser().insertions : []),
		{
			file: ENV_FILE,
			anchor: "config",
			lines: STORE_CONFIG,
			key: by.declared("S3_ENDPOINT"),
		},
		...(["MAX_FILE_BYTES", "MOST_MESSAGE_FILES", "FILE_TYPES"] as const).map(
			(name) => ({
				file: LIMITS,
				anchor: "limits",
				lines: FILE_LIMITS[name],
				key: by.declared(name),
			}),
		),
		{
			file: SERVER_INDEX,
			anchor: "start-imports",
			lines: [`import { objectStore } from "${OBJECTS_IMPORT}";`],
			key: by.imported(["objectStore"], OBJECTS_IMPORT),
			usedBy: [CHECKED],
		},
		{
			file: SERVER_INDEX,
			anchor: CHECKED.anchor,
			lines: ["objectStore();"],
			key: CHECKED.key,
		},
		{
			file: SERVER_INDEX,
			anchor: "start-imports",
			lines: [`import { files } from "${FILES_IMPORT}";`],
			key: by.imported(["files"], FILES_IMPORT),
			usedBy: [GIVEN],
		},
		{
			file: SERVER_INDEX,
			anchor: GIVEN.anchor,
			lines: ["files,"],
			key: GIVEN.key,
		},
		{
			file: COMPOSE,
			anchor: "environment",
			lines: [
				"# The object store by its service's name, as S3_ENDPOINT in .env does not.",
				"S3_ENDPOINT: http://storage:3900",
			],
		},
		{ file: COMPOSE, anchor: "volume-names", lines: ["storage:"] },
		{ file: COMPOSE, anchor: "services", lines: STORAGE_SERVICE },
		{
			file: APP,
			anchor: "route-imports",
			lines: [`import { takeFiles } from "${BYTES_IMPORT}";`],
			key: by.imported(["takeFiles"], BYTES_IMPORT),
			usedBy: [TAKEN],
		},
		{
			file: APP,
			anchor: TAKEN.anchor,
			lines: ["takeFiles(app);"],
			key: TAKEN.key,
		},
	];
}

export function addFiles(
	root: string,
	formatting: Formatting = {},
): {
	written: string[];
	skipped: string[];
	insertions: FlowInsertion[];
	byHand?: string[];
	dependencies?: string[];
} {
	const at = (path: string) => join(root, ...path.split("/"));
	const refused = (why: string) =>
		new Error(`${COMMAND} is refused, nothing written: ${why}`);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`${COMMAND} needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const lacking =
		serverProblem(root, COMMAND) ?? backendPackageProblem(COMMAND, root);
	if (lacking !== undefined) throw new Error(lacking);
	if (!existsSync(at(HOOKS))) {
		throw refused(
			"this project was written --no-auth, and a file is kept for a person signed in",
		);
	}
	if (!existsSync(at(LIMITS))) {
		throw refused(
			`the flow engine reads a person's files, and this project has none (no ${LIMITS}): run psytogen add flow first`,
		);
	}
	const reader = readerOf(COMMAND, root);
	const directory = `${MODULES}/${FILES_MODULE}`;
	const moduleFile = `${directory}/module.ts`;
	const held = reader.text(moduleFile);
	if (held !== undefined && !markedByAddModule(held)) {
		throw refused(`${moduleFile} is there, and add module did not write it`);
	}
	const taken =
		ruleLacking(reader, FILES_MODULE, "mayKeep") ??
		composerKeyTaken(reader, FILES_MODULE);
	if (taken !== undefined) throw refused(taken);
	const takes = filesTaken(root, (path) => reader.text(path));
	const routes = reader.text(`${directory}/routes.ts`) ?? "";
	const unrouted = ROUTES.filter(
		({ path }) => !new RegExp(`url: ["']${path}["']`).test(routes),
	);
	const files: Record<string, string> = {
		...moduleFiles(FILES_MODULE, formatting),
		...readTemplates(templateDirectory("files")),
		...(erasing(root) ? filesEraser().files : {}),
		...takes.files,
	};
	const planned = wantedOf(reader, [...insertions(root), ...takes.insertions]);
	checkAnchors(COMMAND, root, files, planned);
	const result = writeTree(root, files);
	const made: FlowInsertion[] = planned.map((i) => {
		const { lines, ...shown } = shownOf(i);
		return {
			...shown,
			lines: typeof lines === "string" ? [lines] : [...lines],
			outcome: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key),
		};
	});
	const offered = unrouted.map(({ name, method, path, access }) =>
		addSurface(root, {
			module: FILES_MODULE,
			name,
			binding: "http",
			method,
			path,
			access,
			offers: name,
			...formatting,
		}),
	);
	made.push(...offered.flatMap((each) => each.insertions));
	const written = [
		...new Set([...result.written, ...offered.flatMap((each) => each.written)]),
	];
	const dependencies = addBackendPackage(root, {
		dependencies: { [S3_CLIENT_PACKAGE]: S3_CLIENT_VERSION },
		devDependencies: {},
		scripts: {},
	});
	const storageStarted = made.some(
		(each) => each.anchor === "services" && each.outcome === "inserted",
	);
	return withVariables(
		root,
		{
			written,
			skipped: [
				...new Set([
					...result.skipped,
					...offered.flatMap((each) => each.skipped),
				]),
			].filter((path) => !written.includes(path)),
			insertions: made,
			...(storageStarted
				? {
						byHand: [
							"run docker compose up -d --wait: compose's storage, the project's object store, starts beside the database",
						],
					}
				: {}),
			...(dependencies.length > 0 ? { dependencies } : {}),
		},
		STORE_VARIABLES,
	);
}
