import { ACTED_FOR } from "./admits.js";
import type {
	AccessUnread,
	CheckReport,
	Deviation,
	UnacceptedEval,
	UnmanagedWrite,
	UnrecordedVersion,
	UnwrittenReadModel,
} from "./checker.js";
import { coverer } from "./cover.js";
import type { EvalSighting } from "./eval-sighting.js";
import type { FactEvolutionRead } from "./fact-evolution.js";
import { FORMS, NO_OPT_OUT } from "./forms.js";
import { canonicalJson, type Manifest } from "./manifest.js";
import { areColumns } from "./marks.js";
import type { CommandSighting } from "./readers/command-registry.js";
import type { ReadPage } from "./readers/pages/index.js";
import type { UnreadText } from "./readers/prisma.js";
import { QUERY_FORM, STAGE_FORM } from "./readers/sql.js";
import type {
	FlowSighting,
	HandlerReading,
	RepositorySighting,
	ServiceSighting,
	Sighting,
	SqlRead,
	TableRead,
	TableWrite,
	ToolSighting,
} from "./reading.js";
import { isUnder, normalisePath, type Tree } from "./tree.js";
import {
	CALLER_SOURCES,
	type DatabaseTaker,
	type EvalPass,
	type EvalPoint,
	type PolicyVersion,
	type SchemaTable,
	type WrittenCaller,
} from "./vocabulary.js";

export const READERS = ["none", "fastify-trpc"] as const;

export type ReaderName = (typeof READERS)[number];

export type CheckOptions = {
	service: string;
	include: string[];
	external: string[];
	reader: ReaderName;
	packages?: Record<string, string>;
};

export type CheckReading = {
	pages: ReadPage[];
	clients?: string[];
	tables: SchemaTable[];
	unresolved: UnreadText[];
	writes: TableWrite[];
	reads?: TableRead[];
	handlers?: HandlerReading[];
	tableReads?: SqlRead[];
	flows?: FlowSighting[];
	tools?: ToolSighting[];
	services?: ServiceSighting[];
	repositories?: RepositorySighting[];
	commands?: CommandSighting[];
};

export type CheckOutput = {
	version: 1;
	options: CheckOptions;
	report: CheckReport;
	sightings: Sighting[];
	reading: CheckReading | null;
	coverage: {
		managed: number;
		total: number;
		optedOut: number;
		modules: DeclaredCoverage[];
		clients: DeclaredCoverage[];
		unmanaged?: UnmanagedCoverage[];
	};
	evals?: EvalSighting[];
	evolution?: FactEvolutionRead[];
};

export type UnmanagedCoverage = { module: string; files: string[] };

export type DeclaredCoverage = {
	name: string;
	managed: number;
	optedOut: number;
};

export function coverageOf(
	manifest: Manifest,
	tree: Tree,
): CheckOutput["coverage"] {
	const holders = [...manifest.modules, ...manifest.clients].map((x) => ({
		path: normalisePath(x.path),
		held: { name: x.name, managed: 0, optedOut: 0 },
	}));
	const declared = holders.map((h) => h.held);
	const innermostFirst = [...holders].sort(
		(a, b) => b.path.length - a.path.length,
	);
	const optOuts = manifest.optOuts ?? {};
	for (const f of tree.files) {
		const held = innermostFirst.find((h) => isUnder(f.path, h.path))?.held;
		if (held === undefined) continue;
		held.managed += 1;
		if (Object.hasOwn(optOuts, f.path)) held.optedOut += 1;
	}
	const counted = {
		managed: declared.reduce((n, d) => n + d.managed, 0),
		total: tree.files.length,
		optedOut: declared.reduce((n, d) => n + d.optedOut, 0),
		modules: declared.slice(0, manifest.modules.length),
		clients: declared.slice(manifest.modules.length),
	};
	const listed = manifest.unmanaged.modules;
	if (listed.length === 0) return counted;
	const coverOf = coverer(manifest);
	const held = new Map<string, string[]>(listed.map((u) => [u.name, []]));
	for (const f of tree.files) {
		const cover = coverOf(f.path);
		if (cover?.by === "unmanaged" && cover.module !== undefined)
			held.get(cover.module)?.push(f.path);
	}
	return {
		...counted,
		unmanaged: listed.map((u) => ({
			module: u.name,
			files: [...(held.get(u.name) ?? [])].sort(),
		})),
	};
}

export function describeUnwritten(u: UnwrittenReadModel): string {
	return `${u.readModel} (${u.module}): no write read on ${u.tables.join(", ")}`;
}

export function describeUnaccepted(
	e: UnacceptedEval,
	options: { readonly accept?: boolean } = {},
): string {
	const line = `${e.eval} (${e.module}): no result at ${e.file}`;
	return options.accept === true
		? `${line}; accept a run with psytogen eval ${e.module}.${e.eval} --accept`
		: line;
}

export function describeUnrecorded(u: UnrecordedVersion): string {
	return `${u.module}.${u.fact}@${u.version}: no committed history records a fact of this version`;
}

export function describeUnread(u: UnreadText): string {
	return `${u.file}: ${u.text.split("\n")[0] ?? ""}`;
}

const GATES: Readonly<Record<string, string>> = {
	trpc: "build its procedure on publicProcedure or protectedProcedure, a role asked in its service's rule",
	http: "give its route no hook or onRequest: [requireSession], a role asked in its service's rule",
	mcp: "write its tool tool({ name, service, approval: true }) and its endpoint's route app.route({ method, url, handler }) with no hook or onRequest: [requireSession], a role asked in its service's rule",
	page: "put its route under AuthRequiredRoute or under no guard",
};

export function describeAccessUnread(a: AccessUnread): string {
	const line = `${a.file}: ${a.name} (${a.binding})`;
	const kept =
		a.builder === undefined ? line : `${line} · builder: ${a.builder}`;
	const form = GATES[a.binding];
	return form === undefined ? kept : `${kept}: ${form}`;
}

export function describeUnmanagedWrite(w: UnmanagedWrite): string {
	return `${w.file}: ${w.op} on ${w.table}`;
}

export function describeCaller(c: WrittenCaller): string {
	return c.unread === undefined
		? `${c.source} as ${c.as}`
		: `not read, ${c.unread}; write it whole in place, { source: "<${CALLER_SOURCES.join("|")}>", user }`;
}

export function describeDatabaseTaker(t: DatabaseTaker): string {
	return t.takes.join("; ");
}

export function describePolicyVersion(v: PolicyVersion): string {
	return `from ${v.from}${v.askAgain ? ", asked again" : ""}`;
}

const MODULE_UNLISTED =
	"its module's registration; import that there and add it to registrations";

export function describeDeviation(d: Deviation): string {
	switch (d.kind) {
		case "unmanaged-file":
			return `${d.kind} ${d.file}: no declaration covers it`;
		case "forbidden-import":
			return `${d.kind} ${d.file}: imports ${d.specifier}, from layer ${d.fromLayer} into layer ${d.toLayer}`;
		case "module-cycle":
			return `${d.kind} ${d.file}: modules ${quotedList(d.modules)} import ${d.modules.length === 2 ? "each other" : "one another in a loop"} (${d.imports.map((i) => `${i.from} imports ${i.to} in ${joinedList(i.files)}`).join("; ")}); move what they share into a module they each import`;
		case "undeclared-surface":
			return `${d.kind} ${d.file}: ${d.name} (${d.binding}) is sighted but not declared`;
		case "facts-mutated":
			return d.op === "cascade"
				? `${d.kind} ${d.file}: ${d.table} is declared facts but the schema cascades deletes into it`
				: `${d.kind} ${d.file}: ${d.table} is declared facts but the code calls ${d.op} on it`;
		case "exception-unused":
			return `${d.kind} ${d.file}: ${d.table} declares an exception for ${d.op} here, but no such write was read`;
		case "page-outside-base":
			return `${d.kind} ${d.file}: the client ${d.client} is served at ${d.base}, its page ${d.path} outside it; write its path under ${d.base}`;
		case "outside-the-form":
			return `${d.kind} ${d.file}: ${d.text}; write ${FORMS[d.form]}${NO_OPT_OUT.includes(d.form) ? "" : ", or opt the file out: settings.optOuts { file, why }"}`;
		case "out-of-place":
			return `${d.kind} ${d.file}: the ${d.sighted} ${d.name} sits outside its place; move it to ${d.place}`;
		case "opt-out-unused":
			return `${d.kind} ${d.file}: settings.optOuts opts it out, but nothing here leaves a form an opt-out marks; remove the opt-out`;
		case "surface-ambiguous":
			return `${d.kind} ${d.file}: ${d.name} (${d.binding}) is declared once and sighted under more than one binding; a surface's name is unique, so rename one`;
		case "kept-differs":
			return `${d.kind} ${d.file}: ${d.table} is written ${d.way} (${d.op}), which read model ${d.readModel} does not declare`;
		case "rebuild-missing":
			return `${d.kind} ${d.file}: read model ${d.readModel} declares this rebuild, but no such file was read`;
		case "undeclared-flow":
			return `${d.kind} ${d.file}: ${d.name} is sighted as a flow but not declared`;
		case "flow-unlisted":
			return `${d.kind} ${d.file}: no worker runs ${d.name}: ${d.by} does not list ${d.list === "flows" ? "it; import its definition there and add <definition>(deps) to registration's flows" : MODULE_UNLISTED}`;
		case "facts-unlisted":
			return `${d.kind} ${d.file}: the server and the worker are not given ${d.module}'s facts: ${d.by} does not ${d.list === "facts" ? 'give them; import * as facts from "./facts.ts" there and add facts to registration' : `list ${MODULE_UNLISTED}`}`;
		case "wait-unlisted":
			return `${d.kind} ${d.file}: flow ${d.flow} opens the wait "${d.wait}", which its waits do not list`;
		case "wait-reserved":
			return `${d.kind} ${d.file}: flow ${d.flow} opens the wait "${d.wait}", which is reserved: a signal of it resumes a held flow`;
		case "wait-unanswerable":
			return `${d.kind} ${d.file}: flow ${d.flow}'s wait "${d.wait}" is answered by ${d.answer}, which this project cannot honour: it has no sessions (no builder, hook or guard is read as needing one)`;
		case "reaction-unowned":
			return `${d.kind} ${d.file}: flow ${d.flow} starts on the fact "${d.fact}", which no module's facts hold; a reaction takes a module's facts or a party's messages`;
		case "reaction-started":
			return `${d.kind} ${d.file}: flow ${d.flow} starts flow ${d.started}, which lists on: the facts of its kinds start it and nothing else does`;
		case "page-tool-unknown":
			return `${d.kind} ${d.file}: page ${d.page} names the tool "${d.tool}", which no module defines with tool() from @psytogen/flow`;
		case "page-stream-undeclared":
			return `${d.kind} ${d.file}: page ${d.page} streams the flow "${d.flow}", which no module declares`;
		case "page-call-unknown":
			return `${d.kind} ${d.file}: page ${d.page} calls the surface "${d.surface}", which no module declares`;
		case "surface-not-found":
			return `${d.kind} ${d.file}: ${d.name} is declared but not sighted`;
		case "delivery-misnamed":
			return `${d.kind} ${d.file}: the delivery through the gateway ${d.gateway} is named ${d.delivery}; a message to outside:<name>/<destination> is delivered by the delivery of that name, so name it ${d.gateway}`;
		case "send-undelivered":
			return `${d.kind} ${d.file}: ${d.name} sends to outside:${d.delivery}/…, which no delivery takes; write the gateway ${d.delivery} with its delivery (psytogen add gateway ${d.delivery} --delivers), or send to a delivery's party`;
		case "webhook-misnamed":
			return `${d.kind} ${d.file}: the webhook of the gateway ${d.gateway} is named ${d.webhook}, so its calls are from outside:${d.webhook}/<source>; name it ${d.gateway}`;
		case "receive-unproven":
			return `${d.kind} ${d.file}: ${d.name} offers ${d.service}, which ${d.route} runs as its outside system once a call is proven; offered here, it runs for any caller with no proof: offer it by that route alone`;
		case "offer-unknown":
			return `${d.kind} ${d.file}: ${d.name} offers ${d.service}, which no service defines: offer a service, as add service writes one`;
		case "rule-unmatched":
			return d.admits === undefined
				? `${d.kind} ${d.file}: the RULES of ${d.name} names ${d.tool}, which it does not offer: remove that line, or offer the tool`
				: `${d.kind} ${d.file}: ${d.name} offers ${d.tool}, whose rule admits ${d.admits}, and its RULES names no rule for it, so a request for it is put to no role its rule admits: name it in RULES by the rule its service asks`;
		case "rung-unreachable": {
			if (d.unoffered)
				return `${d.kind} ${d.file}: the ESCALATION of ${d.name} names ${d.tool}, none of its tools, so the agent type throws at start: state the path by one of its tools' names, or remove it`;
			if (d.rung === undefined)
				return `${d.kind} ${d.file}: the escalation path of ${d.tool} has no rung, so the agent type throws at start: name its rungs in order, or remove the path`;
			if (d.approvers === undefined)
				return `${d.kind} ${d.file}: the escalation path of ${d.tool} names "${d.rung}", neither user:<id> nor role:<name>, so every access for it is refused: write the rung as user:<id> or role:<name>`;
			const role = d.rung.startsWith("role:");
			const admitting = role ? d.rung : `a role ${d.rung} holds`;
			const so = role
				? "every access for it is refused"
				: d.approvers === ACTED_FOR
					? `the rung notifies ${d.rung} only when the agent acts for them`
					: "the rung notifies no one";
			const state =
				d.service === false
					? `name it in RULES by a rule admitting ${admitting}`
					: `state the rule its service asks, named in RULES, as one admitting ${admitting}`;
			return `${d.kind} ${d.file}: the escalation path of ${d.tool} names ${d.rung}, and a request for it is answered by ${d.approvers}, so ${so}: ${state}, or remove the rung`;
		}
		case "service-unoffered":
			return `${d.kind} ${d.file}: the service ${d.name} is offered by no surface, no command, no agent's tool, no step and no other service: offer it, or remove it`;
		case "write-by-get": {
			const reached =
				d.form === "query"
					? "a query, which a GET reaches"
					: d.form === "subscription"
						? "a subscription, which a GET opens"
						: `a ${d.form} route`;
			const who = `the service ${d.service}`;
			const through = d.sends === true ? "send" : "write";
			const verb = d.sends === true ? "sends outside the project" : "writes";
			const next =
				d.binding === "http"
					? "register it for POST, PUT, PATCH or DELETE"
					: d.form === "subscription"
						? `move the ${through} into a service a mutation offers, which tRPC never runs for a GET; a stream is offered by a subscription alone`
						: "offer it on a mutation, which tRPC never runs for a GET";
			return `${d.kind} ${d.file}: ${d.name} is ${reached}, and ${who} ${verb}: a link on another site makes a signed-in person ${through} through it; ${next}`;
		}
		case "flow-not-found":
			return `${d.kind} ${d.file}: ${d.name} is declared as a flow but not sighted in its module`;
		case "page-not-found":
			return `${d.kind} ${d.file}: page ${d.page} is declared but no route of its client was read for it`;
		case "purpose-missing":
			return `${d.kind} ${d.file}: ${d.layer === "providers" ? "provider" : "wiring part"} ${d.module} ${d.blank ? "states a blank purpose" : "states no purpose"}: add purpose: "<what it does for the server, and why it exists>" to its defineModule`;
		case "module-not-found":
			return `${d.kind} ${d.file}: modulePaths lists ${d.path} (module ${d.module}), which is no directory`;
		case "table-not-found":
			return `${d.kind} ${d.file}: ${d.name} is named as a table but no model of the schema is it`;
		case "table-unowned":
			return `${d.kind} ${d.file}: table "${d.table}" belongs to no module; list it in the tables of the module that owns it`;
		case "table-owned-twice":
			return `${d.kind} ${d.file}: table "${d.table}" is owned by modules ${quotedList(d.modules)}; a table belongs to one module`;
		case "relation-noted":
			return `${d.kind} ${d.file}: table "${d.table}" relates to "${d.to}" by a /// relation: note, which only a read model's table may hold; state the relation with @relation`;
		case "undeclared-eval":
			return `${d.kind} ${d.file}: ${d.name} is sighted as an eval but not declared`;
		case "template-hole-unslotted":
			return `${d.kind} ${d.file}: {{${d.hole}}} in template ${d.name} (${d.module}) is none of its slots; add the slot or remove the hole`;
		case "eval-file-missing":
			return `${d.kind} ${d.file}: eval ${d.eval} is declared, but no such file was read`;
		case "eval-flow-unknown":
			return `${d.kind} ${d.file}: eval ${d.eval} names the flow "${d.flow}", which no module declares`;
		case "eval-cases-refused":
			return `${d.kind} ${d.file}: ${d.refused}`;
		case "adapter-uncontracted":
			return `${d.kind} ${d.file}: ${d.adapter} (${d.module}) is an adapter of ${d.port}, but no file read runs it through ${d.contract}`;
		case "table-shape-missing":
			return `${d.kind} ${d.file}: ${shapePiece(d)}: ${d.expected} expected, ${d.found ?? "none"} found; the engine requires it`;
		case "table-unheld":
			return `${d.kind} ${d.file}: no entry erases the rows of ${d.table}, whose ${joinedList(d.people)} ${d.people.length === 1 ? "names" : "name"} a person, so no export shows them and an erasure leaves them, unless a cascade takes them; ${areColumns(d.people) ? "run psytogen add gdpr again, which writes its entry, or " : ""}add <name>: { erase: <erase>, read: <read> } to holdings there, <name> one no entry has, <erase> and <read> two repository functions of the table's module`;
		case "retention-refused":
			return `${d.kind} ${d.file}: the retention of ${d.name}: ${d.why}`;
		case "upcaster-missing":
			return `${d.kind} ${d.file}: ${d.fact} is at version ${d.version} in versions, but upcast holds no "${d.fact}@${d.from}"; a ${d.fact} recorded at version ${d.from} cannot be read`;
		case "undeclared-page":
			return `${d.kind} ${d.file}: ${d.page} is sighted as a page but not declared`;
		case "write-outside-owner":
			return `${d.kind} ${d.file}: module "${d.module}" calls ${d.op} on ${d.table}, which module "${d.owner}" owns`;
		case "write-misplaced":
			return `${d.kind} ${d.file}: ${d.op} on ${d.table} ${
				d.projection !== undefined
					? `is made outside its read model's projection; write it in ${d.projection}`
					: d.facts === true
						? "is made outside the engine; append it in a repository function with stage(…)"
						: `is made outside a repository function; stage it in one: ${STAGE_FORM}`
			}`;
		case "write-at-once":
			return `${d.kind} ${d.file}: the repository function ${joinedList(d.repositories)} makes ${d.op} on ${d.table} at once; stage it: ${STAGE_FORM}, its parameter unannotated`;
		case "read-misplaced":
			return d.facts === true
				? `${d.kind} ${d.file}: a read of ${d.table} is made outside the engine; read it in a repository function with load(…) or in a read model's projection`
				: `${d.kind} ${d.file}: a read of ${d.table} is made outside a repository function's query; read it in one: ${QUERY_FORM}`;
		case "surface-outside-module":
			return `${d.kind} ${d.file}: ${d.name} (${d.binding}) is declared by module "${d.module}" and sighted in module "${d.sightedIn}"`;
		case "route-registered-twice":
			return d.others.length === 0
				? `${d.kind} ${d.file}: ${d.name} is registered here twice`
				: `${d.kind} ${d.file}: ${d.name} is registered here and in ${d.others.join(", ")}`;
	}
}

function quotedList(names: readonly string[]): string {
	return joinedList(names.map((n) => `"${n}"`));
}

function joinedList(items: readonly string[]): string {
	const last = items.at(-1) ?? "";
	return items.length < 2
		? last
		: `${items.slice(0, -1).join(", ")} and ${last}`;
}

export function shapePiece(
	d: Extract<Deviation, { kind: "table-shape-missing" }>,
): string {
	const where =
		d.column !== undefined
			? `.${d.column}`
			: d.primaryKey === true
				? " primary key"
				: d.unique !== undefined
					? ` unique ${d.unique}`
					: d.index !== undefined
						? ` index ${d.index}`
						: "";
	return `${d.table}${where}`;
}

export function passText(pass: EvalPass): string {
	return namesText([
		...(pass.score === undefined ? [] : [`score at least ${pass.score}`]),
		...(pass.differing === undefined
			? []
			: [`differing at most ${pass.differing}`]),
	]);
}

function namesText(names: readonly string[]): string {
	return names.length === 0 ? "none" : names.join(", ");
}

export function pointsText(points: readonly EvalPoint[]): string {
	return namesText(
		points.map((p) => {
			const bounds = [
				...(p.after === undefined ? [] : [`after ${p.after}`]),
				...(p.until === undefined ? [] : [`until ${p.until}`]),
				...(p.person === undefined || p.person.length === 0
					? []
					: [`person ${p.person.join(" ")}`]),
			];
			return bounds.length === 0 ? p.name : `${p.name} (${bounds.join(", ")})`;
		}),
	);
}

export function serialiseCheckOutput(output: CheckOutput): string {
	return canonicalJson(output);
}
