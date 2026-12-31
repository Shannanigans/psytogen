import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	FORM_RENDERS,
	isUnderBase,
	PAGE_RENDERS,
	type PageRender,
	READ_FIELDS,
	routeKey,
	urlPaths,
} from "@psytogen/mapper";
import { hasEntity } from "./add-entity.js";
import { withFilesTaken } from "./add-files.js";
import { flowNameProblem } from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
	modulesOf,
	routerKey,
	UNFORMATTED,
} from "./add-module.js";
import {
	POLICIES_FILE,
	POLICIES_KEY,
	POLICIES_ROUTER,
	POLICY_READ,
} from "./add-policies.js";
import { MODULE_ROUTER, olderFormProblem } from "./add-surface.js";
import {
	addToPackage,
	BACKEND_PACKAGE,
	packageProblem,
	readBackendPackage,
} from "./backend-package.js";
import {
	baseUnread,
	capitalised,
	chosenClient,
	clientDirectory,
	type KindInsertion,
	PAGES,
	type PageInput,
	pageDeclaration,
	pageIdentifier,
	pathsSpecifier,
	servedClients,
	urlsOf,
} from "./clients/index.js";
import { HOOKS } from "./roles.js";
import { asksTerms, policyPageLines } from "./terms.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	type InsertOutcome,
	insertAtAnchor,
	type KeyReader,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export const PAGE_NAME_MAX = 12;

export const POLICY_PACKAGES = {
	"react-markdown": "10.1.0",
	"remark-gfm": "4.0.1",
} as const;

export type AddPageOptions = Formatting & {
	name: string;
	client?: string;
	path: string;
	reads?: string;
	access?: string;
	tools?: string[];
	streams?: string;
	policy?: string;
	render?: string;
};

export type PageInsertion = {
	file: string;
	anchor: string;
	lines: string[];
	outcome: InsertOutcome;
	mark?: string;
};

export type AddPageResult = WriteResult & {
	insertions: PageInsertion[];
	dependencies?: string[];
	into?: string;
};

const PATH = /^\/$|^(\/([A-Za-z0-9._~-]+|:id))+$/;

export function pageNameProblem(
	name: string,
	formatting: Formatting = {},
): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(name)) {
		return `the page name "${name}" must start with a lower-case letter and hold only letters and digits`;
	}
	if (formatting.formatted !== true && name.length > PAGE_NAME_MAX) {
		return `the page name "${name}" is longer than ${PAGE_NAME_MAX} characters: its route line under the guard would pass the project's 80 columns, which its lint refuses${UNFORMATTED}`;
	}
	return undefined;
}

export function pageOptionsProblem(
	options: AddPageOptions,
	readsGiven = options.reads === undefined ? 0 : 1,
	streamsGiven = options.streams === undefined ? 0 : 1,
	rendersGiven = options.render === undefined ? 0 : 1,
	policiesGiven = options.policy === undefined ? 0 : 1,
): string | undefined {
	const { path, reads, access, streams } = options;
	const nameProblem = pageNameProblem(options.name, options);
	if (nameProblem !== undefined) return nameProblem;
	if (!PATH.test(path)) {
		return `--path must be "/" or "/"-led segments of letters, digits, ".", "_", "~" and "-", or ":id", got "${path}"`;
	}
	if (streamsGiven > 1) {
		return "--streams is given once: a page streams one flow, the one at its path's :id";
	}
	if (streamsGiven > 0 && readsGiven > 0) {
		return "--streams and --reads are refused together: a page streams a flow or reads an entity";
	}
	if (streams !== undefined) {
		const [module = "", flow, ...rest] = streams.split(".");
		if (flow === undefined || rest.length > 0) {
			return `--streams must name a flow as <Module>.<name>, got "${streams}"`;
		}
		const named =
			moduleNameProblem(module, options) ?? flowNameProblem(flow, options);
		if (named !== undefined) return `--streams ${streams}: ${named}`;
	}
	if (policiesGiven > 1) {
		return "--policy is given once: a page shows one policy";
	}
	if (
		options.policy !== undefined &&
		!/^[A-Za-z0-9_-]+$/.test(options.policy)
	) {
		return `--policy must name a policy in letters, digits, "-" and "_", got "${options.policy}"`;
	}
	if (policiesGiven > 0 && readsGiven + streamsGiven > 0) {
		return "--policy is refused with --reads and with --streams: a page shows a policy, reads an entity or streams a flow";
	}
	if (policiesGiven > 0 && access !== undefined && access !== "anyone") {
		return "--policy takes --access anyone alone: a policy is read by anyone, signed in or not";
	}
	const ids = path.split("/").filter((segment) => segment === ":id").length;
	if (readsGiven > 0 && ids !== 1) {
		return `--reads needs the path to hold :id once, the entity's id, got "${path}"`;
	}
	if (streamsGiven > 0 && ids !== 1) {
		return `--streams needs the path to hold :id once: an agent type's conversation, or the record another flow runs on, got "${path}"`;
	}
	if (readsGiven === 0 && streamsGiven === 0 && ids > 0) {
		return `--path holds :id, which only a page with --reads or --streams takes, got "${path}"`;
	}
	if (readsGiven > 1) {
		return "--reads is given once: a page reads one entity, at its path's :id";
	}
	if (reads !== undefined && !/^[A-Z][A-Za-z0-9]*$/.test(reads)) {
		return `--reads must name an entity: an upper-case letter, then letters and digits, got "${reads}"`;
	}
	if (access !== undefined && access !== "anyone" && access !== "signed-in") {
		if (access.startsWith("role:")) {
			return `--access ${access} is refused: the client has no role guard (AuthRequiredRoute grants signed-in), so a page takes anyone or signed-in`;
		}
		return `--access must be anyone or signed-in, got "${access}"`;
	}
	const seen = new Set<string>();
	for (const tool of options.tools ?? []) {
		if (tool === "describe") {
			return "--tools describe is refused: describe is offered to every flow; name the page's own tools";
		}
		if (!/^[a-z][A-Za-z0-9_]*$/.test(tool)) {
			return `--tools must name a tool: a lower-case letter, then letters, digits and _, got "${tool}"`;
		}
		if (seen.has(tool)) return `--tools names ${tool} twice`;
		seen.add(tool);
	}
	if (rendersGiven > 1) {
		return "--render is given once: a page is rendered one way";
	}
	const { render } = options;
	if (
		render !== undefined &&
		!(PAGE_RENDERS as readonly string[]).includes(render)
	) {
		return `--render must be ${PAGE_RENDERS.slice(0, -1).join(", ")} or ${PAGE_RENDERS.at(-1)}, got "${render}"`;
	}
	return undefined;
}

function moduleDeclaring(
	root: string,
	reader: KeyReader,
	entity: string,
): string | undefined {
	return modulesOf(root).find((module) =>
		reader
			.declarations(`${MODULES}/${module}/entities.ts`)
			.some(
				(each) =>
					each.callee === "defineEntity" && each.fields.get("name") === entity,
			),
	);
}

function readsProblem(input: PageInput): string | undefined {
	return input.reads !== undefined && input.auth && input.access === "anyone"
		? "--reads with --access anyone is refused: with auth the entity's get needs a session, so a page reading an entity is signed-in"
		: undefined;
}

export function addPage(root: string, options: AddPageOptions): AddPageResult {
	const problem = pageOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { name, path, reads } = options;
	const at = (file: string) => join(root, ...file.split("/"));
	const reader = readerOf("add page", root);
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add page needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	if (!existsSync(at(PAGES))) {
		throw new Error(
			`add page needs ${PAGES} under the root (add the client with psytogen add client)`,
		);
	}
	const client = chosenClient(root, "add page", options.client);
	const base = client.base;
	if (base === undefined) {
		throw new Error(`add page is refused: ${baseUnread(client.name)}`);
	}
	if (!isUnderBase(path, base)) {
		throw new Error(
			`--path ${path} is refused: the client ${client.name} is served at ${base}, so each of its pages' paths begins there`,
		);
	}
	const nearer = servedClients(root, "add page").find(
		(other) =>
			other.name !== client.name &&
			other.base !== undefined &&
			other.base.length > base.length &&
			isUnderBase(path, other.base),
	);
	if (nearer !== undefined) {
		throw new Error(
			`--path ${path} is refused: it lies under ${nearer.base}, where the client ${nearer.name} is served, which answers it, not the client ${client.name}`,
		);
	}
	const auth = existsSync(at(HOOKS));
	const { policy } = options;
	const access =
		options.access ?? (auth && policy === undefined ? "signed-in" : "anyone");
	if (!auth && access !== "anyone") {
		throw new Error(
			`--access ${access} needs auth: this project was written with --no-auth (no ${HOOKS}), so only anyone is allowed`,
		);
	}
	if (options.streams !== undefined && auth && access === "anyone") {
		throw new Error(
			"--streams with --access anyone is refused: with auth the flow's start, follow and signal need a session, so a chat page is signed-in",
		);
	}
	const clientPackage = `${clientDirectory(client.name)}/package.json`;
	if (policy !== undefined) {
		const offered = by.property(POLICY_READ, MODULE_ROUTER);
		if (!reader.has(POLICIES_ROUTER, "procedures", offered)) {
			throw new Error(
				`--policy ${policy}: ${POLICIES_ROUTER} has no ${POLICY_READ}, which the page calls (run psytogen add policies first)`,
			);
		}
		const names = reader
			.declarations(POLICIES_FILE)
			.filter((each) => each.callee === "policy")
			.map((each) => each.fields.get("name"));
		if (!names.includes(policy)) {
			throw new Error(
				`--policy ${policy} names no policy ${POLICIES_FILE} states: ${names.length === 0 ? "it states none" : `it states ${names.join(", ")}`}`,
			);
		}
		const unwritable = packageProblem("add page", root, clientPackage);
		if (unwritable !== undefined) throw new Error(unwritable);
	}
	let key: string | undefined = policy === undefined ? undefined : POLICIES_KEY;
	let conversation = false;
	if (reads !== undefined) {
		const module = moduleDeclaring(root, reader, reads);
		if (module === undefined) {
			const none = modulesOf(root).includes(reads) && !hasEntity(root, reads);
			throw new Error(
				`--reads ${reads} names no entity declared in ${MODULES}/*/entities.ts${none ? `: the module "${reads}" has none (add it with psytogen add entity ${reads})` : ""}`,
			);
		}
		const router = `${MODULES}/${module}/router.ts`;
		if (
			!reader.has(router, "procedures", by.property("get", MODULE_ROUTER)) ||
			!reader.has(router, "procedures", by.property("follow", MODULE_ROUTER))
		) {
			throw new Error(
				`--reads ${reads}: ${router} has no get and follow, which the page queries (add a flow to the module first: psytogen add flow ${module}.<name>)`,
			);
		}
		key = routerKey(module);
	}
	const { streams } = options;
	const [streamed = "", flow = ""] = (streams ?? "").split(".");
	if (streams !== undefined) {
		const router = `${MODULES}/${streamed}/router.ts`;
		const missing = ["Start", "Follow", "Signal"]
			.map((procedure) => `${flow}${procedure}`)
			.filter(
				(key) =>
					!reader.has(router, "procedures", by.property(key, MODULE_ROUTER)),
			);
		if (missing.length > 0) {
			throw new Error(
				`--streams ${streams}: ${router} has no ${missing.join(", ")}, which the page calls (add the flow first: psytogen add flow ${streams})`,
			);
		}
		key = routerKey(streamed);
		conversation =
			reader.text(`${MODULES}/${streamed}/flows/${flow}.tools.ts`) !==
			undefined;
	}

	const backend = readBackendPackage(root);
	if (typeof backend === "string" || typeof backend.name !== "string") {
		throw new Error(
			`add page needs ${BACKEND_PACKAGE} naming the back end's package, which a client imports its paths from`,
		);
	}
	const { kind } = client;
	const renders = FORM_RENDERS[kind.form];
	const render = options.render as PageRender | undefined;
	if (render === undefined && renders.length > 0) {
		throw new Error(
			`add page needs --render for a client of form "${kind.form}": ${renders.join(", ")}`,
		);
	}
	if (render !== undefined && !renders.includes(render)) {
		throw new Error(
			`--render ${render} is refused: a client of form "${kind.form}" takes ${renders.length === 0 ? "no --render" : renders.join(", ")}`,
		);
	}
	const Name = capitalised(name);
	const guarded = auth && access !== "anyone";
	const tools = options.tools ?? [];
	const declaration = pageDeclaration(client.name, name, reads, tools, streams);
	const found = reader.declaration(PAGES, pageIdentifier(client.name, name));
	const present = found !== undefined;
	if (found !== undefined) {
		const why =
			olderFormProblem(
				PAGES,
				found.identifier,
				READ_FIELDS.page.filter((field) => found.fields.has(field)),
			) ?? fieldsDiffer(PAGES, found, { name, client: client.name });
		if (why !== undefined) {
			throw new Error(`the page name "${name}" is refused: ${why}`);
		}
	}
	const urls = urlsOf(client.name);
	if (
		!present &&
		existsSync(at(urls)) &&
		urlPaths(root, urls, "urls").some((p) => routeKey(p) === routeKey(path))
	) {
		throw new Error(
			`the path "${path}" is refused: ${urls} holds it for another page`,
		);
	}
	const input: PageInput = {
		client: { name: client.name },
		name,
		Name,
		path,
		...(reads === undefined ? {} : { reads }),
		...(streams === undefined ? {} : { streams, flow }),
		...(policy === undefined ? {} : { policy }),
		...(conversation ? { conversation: true as const } : {}),
		...(key === undefined ? {} : { key }),
		...(render === undefined ? {} : { render }),
		guarded,
		access,
		auth,
		declaration,
		paths: pathsSpecifier(backend.name, client.name),
	};
	const kindProblem = present
		? undefined
		: (kind.page.problem(root, input) ?? readsProblem(input));
	if (kindProblem !== undefined) throw new Error(kindProblem);
	const { files, insertions: written } = kind.page.write(input);
	const insertions: KindInsertion[] = [
		...written,
		...(policy === undefined || !auth || !asksTerms(root)
			? []
			: policyPageLines(client.name, input.paths, policy, name)),
	];

	if (present) {
		return {
			written: [],
			skipped: Object.keys(files).sort(),
			insertions: insertions.map((i) => ({
				...shownOf(i),
				outcome: "present",
			})),
		};
	}
	const planned = wantedOf(reader, insertions);
	checkAnchors("add page", root, files, planned);
	const result = writeTree(root, files);
	const dependencies =
		policy === undefined
			? []
			: addToPackage(root, clientPackage, {
					dependencies: POLICY_PACKAGES,
					devDependencies: {},
					scripts: {},
				});
	return withFilesTaken("add page", root, {
		...result,
		insertions: planned.map((i) => ({
			...shownOf(i),
			outcome: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key, i.follows),
		})),
		...(dependencies.length === 0 ? {} : { dependencies, into: clientPackage }),
	});
}
