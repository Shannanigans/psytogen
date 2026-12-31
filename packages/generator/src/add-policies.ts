import { existsSync } from "node:fs";
import { join } from "node:path";
import type { FlowInsertion } from "./add-flow.js";
import {
	composerKeyTaken,
	DECLARATION,
	type Formatting,
	MODULES,
	moduleFiles,
	moduleInsertions,
	routerKey,
	ruleLacking,
	serverProblem,
} from "./add-module.js";
import { addSurface, MODULE_ROUTER } from "./add-surface.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { readTemplates, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	insertAtAnchor,
	type PlannedInsertion,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

const COMMAND = "add policies";

export const POLICIES_MODULE = "Policies";

export const POLICIES_KEY = routerKey(POLICIES_MODULE);

export const POLICY_READ = "read";

export const POLICIES_FILE = `${MODULES}/${POLICIES_MODULE}/policies.ts`;

export const POLICIES_ROUTER = `${MODULES}/${POLICIES_MODULE}/router.ts`;

const NEXT = `write your own text over the example in ${MODULES}/${POLICIES_MODULE}/policies/terms/1.md and the day it holds from in ${POLICIES_FILE}, then show it: psytogen add page terms --path /terms --policy terms, with --render server for an ssr client`;

function bullet(): string[] {
	return [
		`- Policies: \`${POLICIES_FILE}\` states each, texts beside it.`,
		"  Detail: `pnpm psytogen project-policies --help`.",
	];
}

export function addPolicies(
	root: string,
	formatting: Formatting = {},
): WriteResult & { insertions: FlowInsertion[]; byHand?: string[] } {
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
	const reader = readerOf(COMMAND, root);
	const directory = `${MODULES}/${POLICIES_MODULE}`;
	const taken =
		ruleLacking(reader, POLICIES_MODULE, "mayRead") ??
		composerKeyTaken(reader, POLICIES_MODULE);
	if (taken !== undefined) throw refused(taken);
	const offered = reader.has(
		POLICIES_ROUTER,
		"procedures",
		by.property(POLICY_READ, MODULE_ROUTER),
	);
	const files: Record<string, string> = {
		...moduleFiles(POLICIES_MODULE, formatting),
		...Object.fromEntries(
			Object.entries(readTemplates(templateDirectory("policies"))).map(
				([path, text]) => [`${directory}/${path}`, text],
			),
		),
	};
	const briefing = briefingPath(root);
	const unbriefed = (i: { anchor: string }) =>
		i.anchor === BRIEFING_ANCHOR && briefing === undefined;
	const planned = wantedOf<PlannedInsertion>(reader, [
		...moduleInsertions(POLICIES_MODULE),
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
	const result = writeTree(root, files);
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
	const surface = offered
		? { written: [], skipped: [], insertions: [] }
		: addSurface(root, {
				module: POLICIES_MODULE,
				name: POLICY_READ,
				binding: "trpc",
				kind: "query",
				access: "anyone",
				offers: POLICY_READ,
				...formatting,
			});
	return {
		written: [...result.written, ...surface.written],
		skipped: [...result.skipped, ...surface.skipped],
		insertions: [...insertions, ...surface.insertions],
		...(result.written.includes(POLICIES_FILE) ? { byHand: [NEXT] } : {}),
	};
}
