import { existsSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import { addCommand } from "./add-command.js";
import { entityFiles } from "./add-entity.js";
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
import {
	addPolicies,
	POLICIES_FILE,
	POLICIES_MODULE,
	POLICY_READ,
} from "./add-policies.js";
import {
	addReadModel,
	checkRebuildCommand,
	readModelHeldElsewhere,
	rebuildService,
} from "./add-read-model.js";
import { addSurface } from "./add-surface.js";
import {
	copying,
	ERASE_AGAIN,
	ERASURE_MODULE,
	erasersOf,
	HOLDINGS,
} from "./erasers.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { MODELS_ANCHOR, migrationStamp, SCHEMA_FILE } from "./prisma.js";
import {
	compositionInsertions,
	factsInsertions,
	registrationFile,
	registrationOf,
	ungatedInsertions,
} from "./registration.js";
import { HOOKS } from "./roles.js";
import { readTemplates, templateDirectory } from "./templates.js";
import { termsOfClients } from "./terms.js";
import {
	by,
	checkAnchors,
	insertAtAnchor,
	linesOf,
	type PlannedInsertion,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const COMMAND = "add gdpr";

export const ACCEPTANCE_MODULE = "Acceptance";

const UNGATED = {
	[ACCEPTANCE_MODULE]: ["accept", "owed", "withdraw"],
	[ERASURE_MODULE]: ["ask", "asked", "cancel", "exported"],
	Auth: ["me"],
	[POLICIES_MODULE]: [POLICY_READ],
};

const DIRECTORY = `${MODULES}/${ACCEPTANCE_MODULE}`;

const READ_MODEL = "acceptances";

const MODELS = [
	{ model: "Acceptances", table: READ_MODEL },
	{ model: "AcceptanceAnswers", table: "acceptance_answers" },
] as const;

const REQUESTS = { model: "ErasureRequest", table: "erasure_request" };

const REMAINDERS = { model: "ErasureRemainder", table: "erasure_remainder" };

const bullet = () => [
	"- GDPR support: the modules `Acceptance`, `Erasure`.",
	"  Detail: `pnpm psytogen project-gdpr --help`.",
];

const SERVICES = [
	["accept", "mutation"],
	["withdraw", "mutation"],
	["owed", "query"],
] as const;

const ERASURES = [
	["erasePerson", "mutation"],
	["ask", "mutation"],
	["asked", "query"],
	["cancel", "mutation"],
	["requestsList", "query"],
	["exported", "query"],
	["exportPerson", "query"],
] as const;

const WALK_FLOW: FlowShape = {
	command: COMMAND,
	files: () => ({}),
	imports: [],
	records: false,
	offered: false,
};

const PARTS: Record<string, string> = {
	module: DIRECTORY,
	erasure: `${MODULES}/${ERASURE_MODULE}`,
	auth: `${MODULES}/Auth`,
	test: place("integrated"),
};

const OUT_OF_REACH =
	"erasure.erasePerson erases a person whole, for an admin; out of reach of it are backups, logs, recorded evals and what a gateway delivered or was answered: pnpm psytogen the-store --help";

const NEXT = `state in ${POLICIES_FILE} what each policy asks, "acceptance" for terms or "consent" for what a person may withdraw; the example terms are in force already, so every signed-in person is refused what needs a sign-in, code POLICIES_OWED, until they accept them; each client asks them on its page accept, and gives a person their data on its page my-data, both linking to a policy where a page shows it: psytogen add page terms --path /terms --policy terms; in a project with no client, show them what acceptance.owed answers and record it by acceptance.accept: pnpm psytogen project-gdpr --help`;

function acceptanceFiles(
	formatting: Formatting,
	stamp: string | undefined,
	requested: string | undefined,
): Record<string, string> {
	const files = {
		...moduleFiles(ACCEPTANCE_MODULE, formatting),
		...moduleFiles(ERASURE_MODULE, formatting),
		...[ERASURE_MODULE, "Auth", POLICIES_MODULE]
			.map(registrationFile)
			.reduce((all, each) => Object.assign(all, each), {}),
		[`${MODULES}/${ERASURE_MODULE}/flows.ts`]: readTemplates(
			templateDirectory("flow"),
		)["module/flows.ts"] as string,
		...entityFiles(ACCEPTANCE_MODULE),
	};
	for (const [path, text] of Object.entries(gdprSet())) {
		const [part, ...within] = path.split("/");
		const directory = PARTS[part as string];
		if (directory === undefined) continue;
		files[`${directory}/${within.join("/")}`] = text;
	}
	if (stamp !== undefined) {
		files[place("migration", { migration: `${stamp}_${READ_MODEL}` })] =
			gdprSet()["prisma/migration.sql"] as string;
	}
	if (requested !== undefined) {
		files[place("migration", { migration: `${requested}_${REQUESTS.table}` })] =
			gdprSet()["prisma/requests.sql"] as string;
	}
	return files;
}

const gdprSet = () => readTemplates(templateDirectory("gdpr"));

export type AddGdprResult = WriteResult & {
	dependencies?: string[];
	insertions: FlowInsertion[];
	byHand: string[];
};

export function addGdpr(
	root: string,
	options: Formatting &
		Pick<AddFlowOptions, "flow" | "runtime"> & { now?: Date | undefined },
): AddGdprResult {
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
	if (!existsSync(at(HOOKS))) {
		throw refused(
			`this project has no sign-in (no ${HOOKS}), and what it records is a signed-in person's: start the project with psytogen new without --no-auth`,
		);
	}
	const reader = readerOf(COMMAND, root);
	const models = reader.models(SCHEMA_FILE);
	const declared = reader.declaration(
		`${DIRECTORY}/readModels.ts`,
		`${READ_MODEL}ReadModel`,
	);
	const heldAlready = MODELS.find((each) =>
		models.some((m) => m.name === each.model || m.table === each.table),
	);
	const held =
		heldAlready &&
		`${SCHEMA_FILE} already holds the model ${heldAlready.model} or its table ${heldAlready.table}`;
	const requestsHeld = models.some(
		(m) => m.name === REQUESTS.model || m.table === REQUESTS.table,
	);
	const requestTable = `${MODULES}/${ERASURE_MODULE}/tables/erasureRequest.ts`;
	const taken =
		ruleLacking(reader, ACCEPTANCE_MODULE, "mayAnswer") ??
		composerKeyTaken(reader, ACCEPTANCE_MODULE) ??
		ruleLacking(reader, ERASURE_MODULE, "mayErasePerson") ??
		composerKeyTaken(reader, ERASURE_MODULE) ??
		readModelHeldElsewhere(root, reader, ACCEPTANCE_MODULE, READ_MODEL) ??
		(declared === undefined ? held : undefined) ??
		(requestsHeld && !existsSync(at(requestTable))
			? `${SCHEMA_FILE} already holds the model ${REQUESTS.model} or its table ${REQUESTS.table}`
			: undefined);
	if (taken !== undefined) throw refused(taken);

	const erasers = erasersOf(root, reader.text, models);
	const stamp = migrationStamp(formatting.now ?? new Date());
	const asked = termsOfClients(root, COMMAND, reader);
	const files = {
		...asked.files,
		...acceptanceFiles(
			formatting,
			heldAlready === undefined ? stamp : undefined,
			requestsHeld ? undefined : stamp,
		),
		...erasers.files,
	};
	const briefing = briefingPath(root);
	const unbriefed = (i: { anchor: string }) =>
		i.anchor === BRIEFING_ANCHOR && briefing === undefined;
	const schema = gdprSet()["prisma/schema.prisma"] as string;
	const walk: AddFlowOptions = {
		module: ERASURE_MODULE,
		name: "walk",
		startOnly: true,
		flow,
		runtime,
		...formatting,
	};
	planFlowOf(root, walk, WALK_FLOW, files);
	const planned = wantedOf<PlannedInsertion>(reader, [
		...moduleInsertions(ACCEPTANCE_MODULE),
		...moduleInsertions(ERASURE_MODULE),
		...factsInsertions(ACCEPTANCE_MODULE),
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: [...linesOf(schema.replace(/\n$/, "")), ""],
			key: by.model(...MODELS.map(({ model }) => model)),
		},
		{
			file: SCHEMA_FILE,
			anchor: MODELS_ANCHOR,
			lines: [
				...linesOf(
					(gdprSet()["prisma/requests.prisma"] as string).replace(/\n$/, ""),
				),
				"",
			],
			key: by.model(REQUESTS.model, REMAINDERS.model),
		},
		{
			file: `${MODULES}/${ERASURE_MODULE}/module.ts`,
			anchor: "module-tables",
			lines: [`"${REQUESTS.table}",`],
			key: by.element(REQUESTS.table),
		},
		{
			file: `${MODULES}/${ERASURE_MODULE}/module.ts`,
			anchor: "module-tables",
			lines: [`"${REMAINDERS.table}",`],
			key: by.element(REMAINDERS.table),
		},
		...MODELS.map(({ table }) => ({
			file: `${DIRECTORY}/module.ts`,
			anchor: "module-tables",
			lines: [`"${table}",`],
			key: by.element(table),
		})),
		{
			file: `${MODULES}/${ERASURE_MODULE}/registration.ts`,
			anchor: "facts",
			lines: ['standing: ["Erasure.walk"],'],
			key: by.property("standing"),
		},
		{
			file: `${MODULES}/${ERASURE_MODULE}/registration.ts`,
			anchor: "registration-imports",
			lines: ['import { verify } from "./verify.ts";'],
			key: by.imported(["verify"], "./verify.ts"),
		},
		{
			file: `${MODULES}/${ERASURE_MODULE}/registration.ts`,
			anchor: "facts",
			lines: ["verify,"],
			key: by.property("verify"),
		},
		{
			file: registrationOf(ACCEPTANCE_MODULE),
			anchor: "registration-imports",
			lines: ['import { gate } from "./gate.ts";'],
			key: by.imported(["gate"], "./gate.ts"),
		},
		{
			file: registrationOf(ACCEPTANCE_MODULE),
			anchor: "facts",
			lines: ["gate,"],
			key: by.property("gate"),
		},
		...Object.entries(UNGATED).flatMap(([module, names]) =>
			ungatedInsertions(module, names),
		),
		...["Auth", POLICIES_MODULE].flatMap(compositionInsertions),
		...erasers.insertions,
		...asked.insertions,
		{
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: bullet(),
		},
	]);
	checkAnchors(
		COMMAND,
		root,
		files,
		planned.filter((i) => !unbriefed(i)),
	);
	checkRebuildCommand(COMMAND, root, ACCEPTANCE_MODULE, formatting, {
		...files,
		...rebuildService(ACCEPTANCE_MODULE, true),
	});

	const policies = existsSync(at(POLICIES_FILE))
		? undefined
		: addPolicies(root, formatting);
	const result = writeTree(root, files);
	const insertions = planned.map((i): FlowInsertion => {
		const { lines, ...shown } = shownOf(i);
		return {
			...shown,
			lines: typeof lines === "string" ? [lines] : [...lines],
			outcome: unbriefed(i)
				? "absent"
				: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key, i.follows),
		};
	});
	const surfaces = SERVICES.map(([name, kind]) =>
		addSurface(root, {
			module: ACCEPTANCE_MODULE,
			name,
			binding: "trpc",
			kind,
			access: "signed-in",
			offers: name,
			...formatting,
		}),
	);
	const walking = addFlowOf(root, walk, WALK_FLOW);
	surfaces.push(
		...ERASURES.map(([name, kind]) =>
			addSurface(root, {
				module: ERASURE_MODULE,
				name,
				binding: "trpc",
				kind,
				access: "signed-in",
				offers: name,
				...formatting,
			}),
		),
	);
	const kept = addReadModel(root, {
		module: ACCEPTANCE_MODULE,
		name: READ_MODEL,
		from: ACCEPTANCE_MODULE,
		kept: ["inline"],
		...formatting,
	});
	const commands = copying(root)
		? [addCommand(root, { ...formatting, ...ERASE_AGAIN, add: COMMAND })]
		: [];
	const parts = [
		...(policies === undefined ? [] : [policies]),
		result,
		walking,
		...surfaces,
		kept,
		...commands,
	];
	const unique = (paths: string[]) => [...new Set(paths)].sort();
	const written = unique(parts.flatMap((each) => each.written));
	return {
		written,
		skipped: unique(parts.flatMap((each) => each.skipped)).filter(
			(path) => !written.includes(path),
		),
		...(walking.dependencies === undefined
			? {}
			: { dependencies: walking.dependencies }),
		insertions: [
			...(policies?.insertions ?? []),
			...insertions,
			...walking.insertions,
			...surfaces.flatMap((each) => each.insertions),
			...kept.insertions,
			...commands.flatMap((each) => each.insertions),
		],
		byHand: [
			...(policies?.byHand ?? []),
			...(walking.byHand ?? []),
			...(heldAlready === undefined
				? [
						`run pnpm --filter ./backend db:generate, then pnpm --filter ./backend db:deploy, for the models ${MODELS[0].model} and ${MODELS[1].model} written into ${SCHEMA_FILE}: the client gains their types, and their tables ${MODELS[0].table} and ${MODELS[1].table} are created from the migration written beside it`,
					]
				: []),
			...(requestsHeld
				? []
				: [
						`run the same two for the models ${REQUESTS.model} and ${REMAINDERS.model}, whose tables ${REQUESTS.table} and ${REMAINDERS.table} their own migration creates`,
					]),
			...kept.byHand,
			...commands.flatMap((each) => each.byHand),
			...erasers.byHand,
			...asked.byHand,
			...(written.includes(`${DIRECTORY}/facts.ts`) ? [NEXT] : []),
			...(written.includes(HOLDINGS) ? [OUT_OF_REACH] : []),
		],
	};
}
