import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	AT_ROOT,
	basesOverlap,
	type ClientForm,
	isUnderBase,
	place,
} from "@psytogen/mapper";
import { DECLARATION } from "./add-module.js";
import {
	addBackendPackage,
	BACKEND_PACKAGE,
	patchLine,
	projectNameOf,
	readBackendPackage,
} from "./backend-package.js";
import {
	baseProblem,
	baseUnread,
	type ClientKind,
	type ClientPlace,
	COMPOSE,
	clientDirectory,
	clientNameProblem,
	declaredClients,
	kindOf,
	olderClientProblem,
	pathsExport,
	pathsFiles,
	placeValues,
	providerDirectory,
	servedClients,
} from "./clients/index.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { HOOKS } from "./roles.js";
import {
	fitted,
	readTemplates,
	substitute,
	type TemplateSet,
	templateDirectory,
} from "./templates.js";
import { asksTerms, termsParts } from "./terms.js";
import { withVariables } from "./variables.js";
import {
	checkAnchors,
	type InsertOutcome,
	insertAtAnchor,
	markOf,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export { BACKEND_PACKAGE } from "./backend-package.js";
export { ROOT_TSCONFIG } from "./clients/index.js";

const BACKEND = place("service");

export const FIRST_PORT = 5173;

export const SECURITY = "backend/src/providers/csp/csp.ts";

export function securityProblem(root: string): string | undefined {
	return existsSync(join(root, ...SECURITY.split("/")))
		? undefined
		: `add client is refused, nothing written: ${SECURITY} is absent, and what the kind writes imports it`;
}

export type ClientInsertion = {
	file: string;
	anchor: string;
	lines: string[];
	mark?: string;
	outcome: InsertOutcome;
};

export type AddClientResult = WriteResult & {
	insertions: ClientInsertion[];
	dependencies?: string[];
	dependency?: string;
	byHand?: string[];
};

export type ClientFilesOptions = {
	name: string;
	mapper: string;
	runtime: string;
	auth: boolean;
	form: ClientForm;
	place: ClientPlace;
};

export type AddClientOptions = {
	client: string;
	form: ClientForm;
	base: string;
};

function kindFor(form: string): ClientKind {
	const kind = kindOf(form);
	if (kind === undefined) {
		throw new Error(`add client: no such client form "${form}"`);
	}
	return kind;
}

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function setFiles(
	directory: string,
	sets: readonly TemplateSet[],
	values: { name: string; mapper: string; runtime: string } & Record<
		string,
		string
	>,
): Record<string, string> {
	const templates: Record<string, string> = {};
	for (const set of sets) {
		Object.assign(templates, readTemplates(templateDirectory(set)));
	}
	const files: Record<string, string> = {};
	for (const path of Object.keys(templates).sort(compare)) {
		files[`${directory}/${path}`] = fitted(
			substitute(templates[path] ?? "", values),
			values.name,
		);
	}
	return files;
}

export function clientFiles(
	options: ClientFilesOptions,
): Record<string, string> {
	return setFiles(
		clientDirectory(options.place.name),
		kindFor(options.form).sets(options.auth),
		{
			name: options.name,
			mapper: options.mapper,
			runtime: options.runtime,
			...placeValues(options.place),
		},
	);
}

function backendPackage(root: string): {
	name: string;
	mapper: string;
	runtime: string;
} {
	const fields = readBackendPackage(root);
	if (fields === "absent") {
		throw new Error(
			`add client needs ${BACKEND_PACKAGE} under the root, as psytogen new writes it`,
		);
	}
	if (fields === "unreadable") {
		throw new Error(`add client could not read ${BACKEND_PACKAGE} as JSON`);
	}
	const name = projectNameOf(fields);
	if (name === undefined) {
		throw new Error(
			`add client needs ${BACKEND_PACKAGE} named @<name>/backend, as psytogen new writes it`,
		);
	}
	const specifier = (dependency: string): string => {
		const named = fields.dependencies?.[dependency];
		if (typeof named !== "string") {
			throw new Error(
				`add client needs an ${dependency} dependency in ${BACKEND_PACKAGE}, so the client names the same package`,
			);
		}
		return named.replace(/^(file|link):(?=\.\.\/)/, "$1:../");
	};
	return {
		name,
		mapper: specifier("@psytogen/mapper"),
		runtime: specifier("@psytogen/runtime"),
	};
}

export function clientProblem(
	root: string,
	options: AddClientOptions,
	command = "add client",
): string | undefined {
	const { client: name, form, base } = options;
	const servedAtRoot = AT_ROOT.includes(kindFor(form).form);
	const named = clientNameProblem(name) ?? baseProblem(base);
	if (named !== undefined) return named;
	const atRoot = `a client of form "${form}" is served at the site's root, /, alone, so a project holds one`;
	if (servedAtRoot && base !== "/") {
		return `--base ${base} is refused: ${atRoot}`;
	}
	for (const client of declaredClients(root, command)) {
		const older = olderClientProblem(client);
		if (older !== undefined) return older;
	}
	const taken = readerOf(command, root)
		.declarations(DECLARATION)
		.find((each) => each.identifier === name && each.callee !== "defineClient");
	if (taken !== undefined) {
		return `the client name "${name}" is refused: ${DECLARATION} already declares ${name}`;
	}
	for (const client of servedClients(root, command)) {
		const at = client.base;
		if (client.name === name) {
			if (client.kind.form !== form) {
				return `${DECLARATION} declares the client ${name} with form "${client.kind.form}", not "${form}"`;
			}
			if (at !== undefined && at !== base) {
				return `the client ${name} is served at ${at}, not ${base}`;
			}
		} else if (at === undefined) {
			return baseUnread(client.name);
		} else if (basesOverlap(at, base)) {
			return at === base
				? `--base ${base} is refused: the client ${client.name} is served there${servedAtRoot ? `; ${atRoot}` : ""}`
				: isUnderBase(base, at)
					? `--base ${base} is refused: it lies under ${at}, where the client ${client.name} is served`
					: `--base ${base} is refused: the client ${client.name} is served at ${at}, under it`;
		}
	}
	return undefined;
}

function placeOf(root: string, options: AddClientOptions): ClientPlace {
	const before: string[] = [];
	for (const client of declaredClients(root)) {
		if (client.identifier === options.client) break;
		if (kindFor(client.fields.get("form") as string).devServer) {
			before.push(client.identifier);
		}
	}
	return {
		name: options.client,
		base: options.base,
		port: FIRST_PORT + before.length,
	};
}

export function addClient(
	root: string,
	options: AddClientOptions,
): AddClientResult {
	const kind = kindFor(options.form);
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add client needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const problem = clientProblem(root, options);
	if (problem !== undefined) {
		throw new Error(`add client is refused, nothing written: ${problem}`);
	}
	const policies =
		kind.server.readsSecurity === true ? securityProblem(root) : undefined;
	if (policies !== undefined) throw new Error(policies);
	const { name, mapper, runtime } = backendPackage(root);
	const auth = existsSync(at(HOOKS));
	const place = placeOf(root, options);
	const values = { name, mapper, runtime, ...placeValues(place) };
	const reader = readerOf("add client", root);
	const asked =
		auth && asksTerms(root)
			? termsParts(root, reader, kind.form, place, name)
			: { files: {}, insertions: [], byHand: [] };
	const files = {
		...asked.files,
		...clientFiles({ name, mapper, runtime, auth, form: kind.form, place }),
		...setFiles(BACKEND, kind.server.sets(auth), values),
		...pathsFiles(auth, place.name, values),
		...setFiles(providerDirectory(place.name), kind.server.web(auth), values),
	};
	const briefing = briefingPath(root);
	const lines = [...kind.bullet(name, place)];
	const planned = wantedOf(reader, [
		...kind.lines(auth, place),
		...asked.insertions,
	]);
	checkAnchors("add client", root, files, [
		...planned,
		...(briefing === undefined
			? []
			: [{ file: briefing, anchor: BRIEFING_ANCHOR, lines }]),
	]);
	const result = writeTree(root, files);
	const added = addBackendPackage(root, {
		...kind.server,
		exports: pathsExport(place.name),
	});
	const insertions: ClientInsertion[] = planned.map((i) => ({
		...shownOf(i),
		outcome: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key, i.follows),
	}));
	for (const { anchor, lines: block } of kind.compose(place)) {
		insertions.push({
			file: COMPOSE,
			anchor,
			lines: [...block],
			mark: markOf({ file: COMPOSE, anchor }),
			outcome: insertAtAnchor(at(COMPOSE), anchor, block),
		});
	}
	insertions.push({
		file: briefing ?? briefingNamed(root),
		anchor: BRIEFING_ANCHOR,
		lines,
		outcome:
			briefing === undefined
				? "absent"
				: insertAtAnchor(at(briefing), BRIEFING_ANCHOR, lines),
	});
	const dependency = patchLine(root, kind.server);
	return withVariables(
		root,
		{
			...result,
			insertions,
			...(asked.byHand.length > 0 ? { byHand: asked.byHand } : {}),
			...(added.length > 0 ? { dependencies: added } : {}),
			...(dependency === undefined ? {} : { dependency }),
		},
		kind.variables(place),
	);
}
