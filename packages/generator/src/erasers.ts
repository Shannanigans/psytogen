import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { areColumns, place, tablePeople } from "@psytogen/mapper";
import { MODULES } from "./add-module.js";
import {
	compositionInsertions,
	registrationFile,
	ungatedInsertions,
} from "./registration.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import { by, listed, type PlannedInsertion, type Served } from "./write.js";

export const ERASURE_MODULE = "Erasure";

export const HOLDINGS = place("holdings");

export const FILES_MODULE = "Files";

export const FILE_OPENED = "open";

const FILES_ERASER = `${MODULES}/${FILES_MODULE}/gateways/erase.ts`;

const COLUMNS = 80;
const TAB = 2;

/** A table of one of these names, `HOLDINGS`' own entries or a sign-out's counts, is listed as its rows. */
const TAKEN = [
	"acceptances",
	"accounts",
	"copies",
	"files",
	"keys",
	"remainder",
	"request",
	"sessions",
	"streams",
];

export type Erasers = {
	files: Record<string, string>;
	insertions: PlannedInsertion[];
	byHand: string[];
};

const NONE: Erasers = { files: {}, insertions: [], byHand: [] };

type Model = { readonly name: string; readonly table?: string };

const held = (
	name: string,
	[erase, erasing]: readonly [string, string],
	[read, reading]: readonly [string, string],
	stays?: string,
): PlannedInsertion[] => {
	const entry: Served = {
		anchor: stays === undefined ? "holdings" : "first-holdings",
		key: by.property(name),
	};
	const imported = (names: string[], source: string): PlannedInsertion => {
		const line = `import { ${names.join(", ")} } from "${source}";`;
		return {
			file: HOLDINGS,
			anchor: "imports",
			lines:
				line.length <= COLUMNS
					? [line]
					: [
							"import {",
							...names.map((bound) => `\t${bound},`),
							`} from "${source}";`,
						],
			key: by.imported(names, source),
			usedBy: [entry],
		};
	};
	const line = `${name}: { erase: ${erase}, read: ${read} },`;
	return [
		...(erasing === reading
			? [imported([read, erase].sort(), erasing)]
			: [imported([erase], erasing), imported([read], reading)]),
		{
			file: HOLDINGS,
			...entry,
			lines:
				stays === undefined && line.length + TAB <= COLUMNS
					? [line]
					: [
							`${name}: {`,
							`\terase: ${erase},`,
							`\tread: ${read},`,
							...(stays === undefined ? [] : [`\tstays: "${stays}",`]),
							"},",
						],
		},
	];
};

export function tableEraser(
	module: string,
	name: string,
	text: string,
	models: readonly Model[],
): Erasers {
	const file = `${MODULES}/${module}/tables/${name}.ts`;
	const row = tablePeople(file, text, (each) =>
		models.some((m) => m.name === each),
	);
	if (row === undefined || row.people?.length === 0) return NONE;
	const { model, people: columns } = row;
	if (columns === undefined || !areColumns(columns))
		return {
			...NONE,
			byHand: [
				`write how the rows of ${file} are erased and exported, two repository functions, and list them in ${HOLDINGS}, unless an entry there has them: ${columns === undefined ? "a mark in that file is not in the form psytogen check names" : `${columns.join(" and ")} is not a column of its own`}, and add gdpr writes them only by a column naming a person, as by: person(<type>)`,
			],
		};
	const table = models.find((m) => m.name === model)?.table ?? model;
	const taken = TAKEN.includes(table);
	const Name = `${name.slice(0, 1).toUpperCase()}${name.slice(1)}${taken ? "Rows" : ""}`;
	const templates = readTemplates(templateDirectory("table"));
	const where = columns
		.map((column) => `"${column}" = ANY(\${theirs}::text[])`)
		.join(" OR ");
	const written = (template: string) =>
		substitute(
			(templates[template] as string)
				.replaceAll("{{where}}", () => where)
				.replaceAll("{{people}}", () =>
					columns.map((column) => `"${column}"`).join(", "),
				),
			{ Name, table },
		);
	return {
		files: {
			[`${MODULES}/${module}/${name}Erasure.ts`]: written("gdpr/erase.ts"),
			[`${MODULES}/${module}/${name}Export.ts`]: written("gdpr/export.ts"),
		},
		insertions: held(
			taken ? `${table}_rows` : table,
			[`erase${Name}`, `../${module}/${name}Erasure.ts`],
			[`export${Name}`, `../${module}/${name}Export.ts`],
		),
		byHand: [],
	};
}

export const filesEraser = (): Erasers => {
	const templates = readTemplates(templateDirectory("gdpr"));
	return {
		files: {
			...registrationFile(FILES_MODULE),
			...Object.fromEntries(
				["eraseFiles.ts", "exportFiles.ts"].map((file) => [
					`${MODULES}/${FILES_MODULE}/gateways/${file}`,
					templates[`files/${file}`] as string,
				]),
			),
		},
		insertions: [
			...held(
				"files",
				["eraseFiles", "../Files/gateways/eraseFiles.ts"],
				["exportFiles", "../Files/gateways/exportFiles.ts"],
			),
			...ungatedInsertions(FILES_MODULE, [FILE_OPENED]),
			...compositionInsertions(FILES_MODULE),
		],
		byHand: [],
	};
};

const BACKUP = `${MODULES}/Backup`;

export const TEST_SUPPORT = "backend/test";

const NOTED = [
	[
		"ask",
		"asked",
		[
			"yield* rememberRequest(",
			"\t{",
			"\t\tperson: caller.user.id,",
			'\t\tstate: "asked",',
			"\t\taskedAt: request.asked_at,",
			"\t\trunsAt: request.runs_at,",
			"\t},",
			"\t{ after: held?.asked_at },",
			");",
		],
	],
	[
		"cancel",
		"cancelling",
		[
			"yield* rememberRequest({",
			"\tperson: caller.user.id,",
			'\tstate: "cancelled",',
			"\taskedAt: held.asked_at,",
			"\trunsAt: held.runs_at,",
			"});",
		],
	],
] as const;

const REMEMBERED = "../../Backup/gateways/remembered.ts";

const requestsNoted = (): PlannedInsertion[] =>
	NOTED.flatMap(([service, anchor, lines]): PlannedInsertion[] => {
		const file = `${MODULES}/${ERASURE_MODULE}/services/${service}.ts`;
		const noted: Served = { anchor, key: by.called("rememberRequest") };
		return [
			{
				file,
				anchor: "imports",
				lines: [`import { rememberRequest } from "${REMEMBERED}";`],
				key: by.imported(["rememberRequest"], REMEMBERED),
				usedBy: [noted],
			},
			{ file, ...noted, lines: [...lines] },
		];
	});

const KEEP = `${MODULES}/${ERASURE_MODULE}/services/keep.ts`;

const NOTES_WAITING = [
	"const noteWaiting = () =>",
	"\tEffect.gen(function* () {",
	"\t\tconst left: { next?: string | undefined } = {};",
	"\t\tfor (const before of pagesOf(left)) {",
	"\t\t\tconst page = yield* openRequests({ before, limit: PAGE });",
	"\t\t\tconst noted = yield* rememberWaiting(",
	"\t\t\t\tpage.items.flatMap(({ person, state, asked_at, runs_at }) =>",
	"\t\t\t\t\tperson !== null && mayCancel(state)",
	"\t\t\t\t\t\t? [{ person, askedAt: asked_at, runsAt: runs_at }]",
	"\t\t\t\t\t\t: [],",
	"\t\t\t\t),",
	"\t\t\t);",
	"\t\t\tif (!noted) return undefined;",
	"\t\t\tleft.next = page.next;",
	"\t\t}",
	"\t\treturn undefined;",
	"\t});",
	"",
];

const ERASE_PERSON = `${MODULES}/${ERASURE_MODULE}/services/erasePerson.ts`;

const ERASES_AGAIN = [
	"",
	"export const eraseRestored = service({",
	'\tname: "eraseRestored",',
	"\tdescription:",
	'\t\t"Erases again a person a copy brought back, for eraseAgain alone. Answers whether something of them is left.",',
	"\tinput: erasePerson.input,",
	"\trun: ({ person }) =>",
	"\t\tEffect.gen(function* () {",
	"\t\t\tconst caller = yield* Caller;",
	'\t\t\tif (caller.source !== "command" && !mayRunWalk(caller)) {',
	"\t\t\t\treturn yield* refuse(RESTORE_REFUSED.reason, RESTORE_REFUSED.next);",
	"\t\t\t}",
	"\t\t\tconst { state } = yield* eraseWhole(person, RESTORE, true);",
	"\t\t\treturn { state };",
	"\t\t}),",
	"});",
];

export const copiesEraser = (): Erasers => {
	const templates = readTemplates(templateDirectory("gdpr"));
	const again: Served = {
		anchor: "erasing-again",
		key: by.declared("eraseRestored"),
	};
	const waiting: Served = { anchor: "kept", key: by.called("noteWaiting") };
	const forgets: Served = { anchor: "past", key: by.called("forgetNotes") };
	return {
		files: Object.fromEntries(
			[
				["again.ts", `${MODULES}/${ERASURE_MODULE}`],
				["restoreRequests.ts", `${MODULES}/${ERASURE_MODULE}`],
				["note.ts", BACKUP],
				["remembered.ts", `${BACKUP}/gateways`],
				["remembered.test.ts", `${BACKUP}/gateways`],
				["endSessions.ts", `${MODULES}/Auth`],
				["eraseAgain.ts", `${MODULES}/${ERASURE_MODULE}/services`],
				["Erasure.restored.test.ts", place("integrated")],
				["forgotten.ts", TEST_SUPPORT],
			].map(([file, directory]) => [
				`${directory}/${file}`,
				templates[`backup/${file}`] as string,
			]),
		),
		insertions: [
			...held(
				"copies",
				["rememberErased", "../Backup/gateways/remembered.ts"],
				["exportRemembered", "../Backup/gateways/remembered.ts"],
				"it says who was erased or asked to be while a copy holds them",
			),
			...requestsNoted(),
			{
				file: KEEP,
				anchor: "imports",
				lines: [`import { rememberWaiting } from "${REMEMBERED}";`],
				key: by.imported(["rememberWaiting"], REMEMBERED),
				usedBy: [waiting],
			},
			{
				file: KEEP,
				anchor: "imports",
				lines: ['import { mayCancel } from "../request.ts";'],
				key: by.imported(["mayCancel"], "../request.ts"),
				usedBy: [waiting],
			},
			{
				file: KEEP,
				anchor: "imports",
				lines: ['import { openRequests } from "../tables/erasureRequest.ts";'],
				key: by.imported(["openRequests"], "../tables/erasureRequest.ts"),
				usedBy: [waiting],
			},
			{
				file: KEEP,
				anchor: "noting",
				lines: NOTES_WAITING,
				key: by.declared("noteWaiting"),
				usedBy: [waiting],
			},
			{ file: KEEP, ...waiting, lines: ["yield* noteWaiting();"] },
			{
				file: ERASE_PERSON,
				anchor: "imports",
				lines: ['import { RESTORE, RESTORE_REFUSED } from "../again.ts";'],
				key: by.imported(["RESTORE", "RESTORE_REFUSED"], "../again.ts"),
				usedBy: [again],
			},
			{ file: ERASE_PERSON, ...again, lines: ERASES_AGAIN },
			{
				file: `${BACKUP}/gateways/backup.ts`,
				anchor: "imports",
				lines: ['import { forgetNotes } from "./remembered.ts";'],
				key: by.imported(["forgetNotes"], "./remembered.ts"),
				usedBy: [forgets],
			},
			{
				file: `${BACKUP}/gateways/backup.ts`,
				anchor: forgets.anchor,
				lines: ["yield* forgetNotes(copies, now);"],
				key: forgets.key,
			},
			{
				file: `${BACKUP}/restored.ts`,
				anchor: "on-restored",
				lines: [
					'"erasure.eraseAgain":',
					'\t"whoever was erased since the copy may be in each of these still, until it is dropped",',
				],
				key: by.property("erasure.eraseAgain"),
			},
			{
				file: "vitest.integrated.config.ts",
				anchor: "test-setup",
				lines: [
					"setupFiles: [",
					'\tfileURLToPath(new URL("./backend/test/forgotten.ts", import.meta.url)),',
					"],",
				],
				key: by.property("setupFiles"),
			},
		],
		byHand: [],
	};
};

export const ERASE_AGAIN = {
	module: ERASURE_MODULE,
	name: "eraseAgain",
	offers: "eraseAgain",
} as const;

export const copying = (root: string): boolean =>
	existsSync(join(root, `${BACKUP}/restored.ts`));

const filesIn = (root: string, directory: string): string[] =>
	existsSync(join(root, directory))
		? readdirSync(join(root, directory)).sort()
		: [];

export function erasersOf(
	root: string,
	read: (path: string) => string | undefined,
	models: readonly Model[],
): Erasers {
	const modules = listed(root, MODULES).filter((m) => m !== ERASURE_MODULE);
	const tables = modules.flatMap((module) =>
		filesIn(root, `${MODULES}/${module}/tables`)
			.filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
			.map((file) =>
				tableEraser(
					module,
					file.slice(0, -3),
					read(`${MODULES}/${module}/tables/${file}`) ?? "",
					models,
				),
			),
	);
	const all = [
		...tables,
		...(existsSync(join(root, FILES_ERASER)) ? [filesEraser()] : []),
		...(copying(root) ? [copiesEraser()] : []),
	];
	return {
		files: Object.assign({}, ...all.map(({ files }) => files)),
		insertions: all.flatMap(({ insertions }) => insertions),
		byHand: all.flatMap(({ byHand }) => byHand),
	};
}

export const erasing = (root: string): boolean =>
	existsSync(join(root, HOLDINGS));
