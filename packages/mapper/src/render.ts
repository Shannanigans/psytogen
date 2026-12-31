import { accessAdmits, admitsByOffer, compareAccess } from "./admits.js";
import {
	describeCaller,
	describeDatabaseTaker,
	describePolicyVersion,
	describeUnaccepted,
	describeUnwritten,
	shapePiece,
} from "./check-output.js";
import {
	type CheckName,
	type CheckReport,
	type CheckVerdict,
	checkVerdict,
	type Deviation,
} from "./checker.js";
import { coverer } from "./cover.js";
import type { EvalSighting } from "./eval-sighting.js";
import { optOutsOf } from "./forms.js";
import type { Manifest, ManifestModule } from "./manifest.js";
import { type FieldMarks, markWords } from "./marks.js";
import {
	type Marks,
	type Painter,
	PLAIN,
	PLAIN_MARKS,
	type Tone,
} from "./paint.js";
import { isPlatform } from "./platform.js";
import { compareSystems } from "./text.js";
import { compareText } from "./tree.js";
import {
	type AdapterState,
	adapterState,
	columnText,
	factFieldText,
	type Gateway,
	inputWords,
	MIGRATION_WORDS,
	READ_MODEL_WAYS,
	ratesText,
	SCHEME_WORDS,
	type ServiceGate,
} from "./vocabulary.js";

const ADAPTER_MARK: Readonly<Record<AdapterState, CheckVerdict>> = {
	contracted: "holds",
	uncontracted: "fails",
};

const CHECKS = [
	"declared",
	"files-covered",
	"imports-legal",
	"surfaces-declared",
	"facts-not-mutated",
] as const;

const READ_MODELS_KEPT = "read-models-kept";

const FLOWS_DECLARED = "flows-declared";

const PAGE_TOOLS_RESOLVED = "page-tools-resolved";

const PAGE_STREAMS_DECLARED = "page-streams-declared";

const EVALS_DECLARED = "evals-declared";

const TEMPLATES_DECLARED = "templates-declared";

const PORTS_CONTRACTED = "ports-contracted";

const PORT_KINDS: readonly Deviation["kind"][] = ["adapter-uncontracted"];

const TEMPLATE_KINDS: readonly Deviation["kind"][] = [
	"template-hole-unslotted",
];

const EVAL_KINDS: readonly Deviation["kind"][] = [
	"undeclared-eval",
	"eval-file-missing",
	"eval-flow-unknown",
	"eval-cases-refused",
];

export const CHECK_FAILED: Readonly<Record<Deviation["kind"], CheckName>> = {
	"unmanaged-file": "files-covered",
	"forbidden-import": "imports-legal",
	"module-cycle": "imports-legal",
	"undeclared-surface": "surfaces-declared",
	"facts-mutated": "facts-not-mutated",
	"exception-unused": "facts-not-mutated",
	"outside-the-form": "declared",
	"out-of-place": "declared",
	"page-outside-base": "declared",
	"opt-out-unused": "declared",
	"surface-ambiguous": "surfaces-declared",
	"kept-differs": READ_MODELS_KEPT,
	"rebuild-missing": READ_MODELS_KEPT,
	"undeclared-flow": FLOWS_DECLARED,
	"flow-unlisted": FLOWS_DECLARED,
	"wait-unlisted": FLOWS_DECLARED,
	"wait-reserved": FLOWS_DECLARED,
	"wait-unanswerable": FLOWS_DECLARED,
	"reaction-unowned": FLOWS_DECLARED,
	"reaction-started": FLOWS_DECLARED,
	"page-tool-unknown": PAGE_TOOLS_RESOLVED,
	"page-stream-undeclared": PAGE_STREAMS_DECLARED,
	"undeclared-eval": EVALS_DECLARED,
	"eval-file-missing": EVALS_DECLARED,
	"eval-flow-unknown": EVALS_DECLARED,
	"eval-cases-refused": EVALS_DECLARED,
	"surface-not-found": "surfaces-declared",
	"service-unoffered": "surfaces-declared",
	"delivery-misnamed": "declared",
	"send-undelivered": "declared",
	"webhook-misnamed": "declared",
	"receive-unproven": "surfaces-declared",
	"offer-unknown": "surfaces-declared",
	"rule-unmatched": "surfaces-declared",
	"rung-unreachable": "surfaces-declared",
	"write-by-get": "surfaces-declared",
	"flow-not-found": FLOWS_DECLARED,
	"page-not-found": "surfaces-declared",
	"page-call-unknown": "surfaces-declared",
	"module-not-found": "declared",
	"purpose-missing": "declared",
	"table-not-found": "declared",
	"table-unowned": "declared",
	"table-owned-twice": "declared",
	"relation-noted": "declared",
	"template-hole-unslotted": TEMPLATES_DECLARED,
	"adapter-uncontracted": PORTS_CONTRACTED,
	"table-shape-missing": "declared",
	"table-unheld": "declared",
	"retention-refused": "declared",
	"upcaster-missing": "facts-not-mutated",
	"facts-unlisted": "declared",
	"undeclared-page": "surfaces-declared",
	"surface-outside-module": "surfaces-declared",
	"write-outside-owner": "declared",
	"write-misplaced": "declared",
	"write-at-once": "declared",
	"read-misplaced": "declared",
	"route-registered-twice": "declared",
};

function evalText(
	name: string,
	sighted: EvalSighting | undefined,
	given: boolean,
): string {
	if (!given) return name;
	if (sighted === undefined) return `${name} (no file)`;
	const result = sighted.result;
	if (result === null) return `${name} (no result)`;
	if (result === "unreadable") return `${name} (result unreadable)`;
	const failing = result.results.filter((r) => r.verdict === "fail").length;
	const n = result.results.length;
	const cases = sighted.cases.length;
	return `${name} (${cases} case${cases === 1 ? "" : "s"} · ${n} result${n === 1 ? "" : "s"} · ${failing} failing)`;
}

const EMPTY = "-";

const NOT_READ = "not read";

const NOT_NAMED = "not named";

function normalisePath(path: string): string {
	let p = path.split("\\").join("/");
	while (p.startsWith("./")) p = p.slice(2);
	while (p.endsWith("/")) p = p.slice(0, -1);
	return p === "." ? "" : p;
}

function isUnder(file: string, dir: string): boolean {
	return dir === "" || file === dir || file.startsWith(`${dir}/`);
}

function moduleOf(
	modules: readonly { name: string; path: string }[],
	file: string,
): string | undefined {
	const f = normalisePath(file);
	let best: { name: string; length: number } | undefined;
	for (const m of modules) {
		const p = normalisePath(m.path);
		if (!isUnder(f, p)) continue;
		if (best === undefined || p.length > best.length) {
			best = { name: m.name, length: p.length };
		}
	}
	return best?.name;
}

function list(items: readonly string[]): string {
	return items.length === 0 ? EMPTY : items.join(", ");
}

function keeperOf(
	modules: readonly ManifestModule[],
	table: string,
): string | undefined {
	return modules.find(
		(m) =>
			m.tables.includes(table) ||
			m.entities.some((e) => e.tables.includes(table)),
	)?.name;
}

function declarerOf(
	modules: readonly ManifestModule[],
	name: string,
): string | undefined {
	return modules.find((m) => m.surfaces.some((s) => s.name === name))?.name;
}

function readModelOwner(
	modules: readonly ManifestModule[],
	name: string,
): string | undefined {
	return modules.find((m) => (m.readModels ?? []).some((r) => r.name === name))
		?.name;
}

function readModelCounts(m: ManifestModule): string {
	const models = m.readModels ?? [];
	return list(
		READ_MODEL_WAYS.map(
			(way) =>
				[way, models.filter((r) => r.kept.includes(way)).length] as const,
		)
			.filter(([, n]) => n > 0)
			.map(([way, n]) => `${way === "on-read" ? "on read" : way} ${n}`),
	);
}

function accessCounts(
	m: ManifestModule,
	admitsOf: (offers: string | undefined) => string | undefined,
): string {
	const counts = new Map<string, { access: string; count: number }>();
	for (const s of m.surfaces) {
		if (s.access === undefined) continue;
		const key = accessAdmits(s.access, admitsOf(s.offers));
		const held = counts.get(key);
		if (held === undefined) counts.set(key, { access: s.access, count: 1 });
		else held.count += 1;
	}
	return list(
		[...counts]
			.sort(
				([a, x], [b, y]) =>
					compareAccess(x.access, y.access) || compareText(a, b),
			)
			.map(([key, { count }]) => `${key} ${count}`),
	);
}

type Run = { text: string; tone?: Tone };

type Cell = string | readonly Run[];

function plainOf(cell: Cell): string {
	return typeof cell === "string" ? cell : cell.map((r) => r.text).join("");
}

function paintedOf(cell: Cell, paint: Painter): string {
	return typeof cell === "string"
		? cell
		: cell
				.map((r) => (r.tone === undefined ? r.text : paint(r.text, r.tone)))
				.join("");
}

function table(
	title: string,
	header: readonly string[],
	rows: readonly (readonly Cell[])[],
	paint: Painter,
): string {
	const widths = header.map((h, i) =>
		Math.max(h.length, ...rows.map((r) => plainOf(r[i] ?? "").length)),
	);
	const line = (cells: readonly Cell[]) =>
		cells
			.map(
				(c, i) =>
					`${paintedOf(c, paint)}${" ".repeat((widths[i] ?? 0) - plainOf(c).length)}`,
			)
			.join(" | ")
			.trimEnd();
	return [
		paint(title, "bright"),
		line(header.map((h): Cell => [{ text: h, tone: "label" }])),
		...rows.map(line),
	].join("\n");
}

function sortRows(rows: Cell[][]): Cell[][] {
	return rows.sort((a, b) => {
		for (let i = 0; i < Math.max(a.length, b.length); i++) {
			const c = compareText(plainOf(a[i] ?? ""), plainOf(b[i] ?? ""));
			if (c !== 0) return c;
		}
		return 0;
	});
}

function surfaceName(name: string, binding: string | undefined): string {
	return binding === undefined ? name : `${name} (${binding})`;
}

export function renderText(
	manifest: Manifest,
	report?: CheckReport,
	evals?: readonly EvalSighting[],
	{
		paint = PLAIN,
		marks = PLAIN_MARKS,
	}: { paint?: Painter; marks?: Marks } = {},
): string {
	const pages = manifest.clients.flatMap((c) => c.pages);
	const surfaces = manifest.modules.flatMap((m) => m.surfaces);

	const entityRows = sortRows(
		manifest.modules.flatMap((m) =>
			m.entities.map((e) => [
				e.name,
				e.module,
				e.history ? "yes" : "no",
				list(
					surfaces
						.filter((s) => s.writes?.includes(e.name) === true)
						.map((s) => s.name),
				),
				list(pages.filter((p) => p.reads.includes(e.name)).map((p) => p.name)),
				list(e.tables),
			]),
		),
	);

	const factRows = sortRows(
		manifest.modules.flatMap((m) =>
			m.entities.flatMap((e) =>
				(e.facts ?? []).map((f) => [
					e.name,
					f.name,
					f.version === undefined ? NOT_READ : String(f.version),
					f.fields === undefined ? NOT_READ : list(f.fields.map(factFieldText)),
				]),
			),
		),
	);

	const failed = new Map<string, Set<CheckName>>();
	const holders = [
		...manifest.modules,
		...manifest.clients.map((c) => ({
			name: `client:${c.name}`,
			path: c.path,
		})),
	];
	const unmanagedRows: { row: string[]; tone?: Tone }[] = [
		...manifest.unmanaged.modules.map((u) => ({
			row: ["module", u.name, u.path],
			tone: "unmanaged" as const,
		})),
		...manifest.unmanaged.files.map((f) => ({
			row: ["file", EMPTY, f],
			tone: "unmanaged" as const,
		})),
	];
	const deviationRow = (row: string[]): void => {
		unmanagedRows.push({ row, tone: "fails" });
	};
	for (const d of report?.deviations ?? []) {
		if (d.kind === "module-cycle") {
			for (const name of d.modules) {
				const set = failed.get(name) ?? new Set<CheckName>();
				set.add(CHECK_FAILED[d.kind]);
				failed.set(name, set);
			}
			continue;
		}
		const owner =
			d.kind === "facts-mutated" || d.kind === "exception-unused"
				? keeperOf(manifest.modules, d.table)
				: d.kind === "surface-ambiguous" || d.kind === "surface-not-found"
					? (declarerOf(manifest.modules, d.name) ?? moduleOf(holders, d.file))
					: d.kind === "kept-differs" || d.kind === "rebuild-missing"
						? readModelOwner(manifest.modules, d.readModel)
						: d.kind === "page-tool-unknown" ||
								d.kind === "page-stream-undeclared" ||
								d.kind === "page-not-found" ||
								d.kind === "page-call-unknown"
							? (manifest.modules.find((m) => m.pages.includes(d.page))?.name ??
								moduleOf(holders, d.file))
							: d.kind === "module-not-found"
								? manifest.modules.find(
										(m) => normalisePath(m.path) === normalisePath(d.path),
									)?.name
								: d.kind === "template-hole-unslotted"
									? manifest.modules.find((m) => m.name === d.module)?.name
									: moduleOf(holders, d.file);
		if (owner !== undefined) {
			const set = failed.get(owner) ?? new Set<CheckName>();
			set.add(CHECK_FAILED[d.kind]);
			failed.set(owner, set);
			continue;
		}
		switch (d.kind) {
			case "unmanaged-file":
			case "opt-out-unused":
				deviationRow([d.kind, EMPTY, d.file]);
				break;
			case "forbidden-import":
				deviationRow([d.kind, d.specifier, d.file]);
				break;
			case "undeclared-surface":
			case "surface-ambiguous":
				deviationRow([d.kind, surfaceName(d.name, d.binding), d.file]);
				break;
			case "surface-not-found":
			case "service-unoffered":
			case "write-by-get":
				deviationRow([d.kind, d.name, d.file]);
				break;
			case "delivery-misnamed":
				deviationRow([d.kind, `${d.delivery} (${d.gateway})`, d.file]);
				break;
			case "send-undelivered":
				deviationRow([d.kind, `${d.delivery} (${d.name})`, d.file]);
				break;
			case "webhook-misnamed":
				deviationRow([d.kind, `${d.webhook} (${d.gateway})`, d.file]);
				break;
			case "receive-unproven":
			case "offer-unknown":
				deviationRow([d.kind, `${d.service} (${d.name})`, d.file]);
				break;
			case "rule-unmatched":
				deviationRow([d.kind, `${d.tool} (${d.name})`, d.file]);
				break;
			case "rung-unreachable":
				deviationRow([
					d.kind,
					d.rung === undefined
						? `${d.tool} (${d.name})`
						: `${d.rung} (${d.tool})`,
					d.file,
				]);
				break;
			case "facts-mutated":
			case "exception-unused":
				deviationRow([d.kind, d.table, d.file]);
				break;
			case "outside-the-form":
				deviationRow([d.kind, d.form, d.file]);
				break;
			case "out-of-place":
				deviationRow([d.kind, `${d.sighted} ${d.name}`, d.file]);
				break;
			case "kept-differs":
			case "rebuild-missing":
				deviationRow([d.kind, d.readModel, d.file]);
				break;
			case "undeclared-flow":
			case "flow-unlisted":
			case "flow-not-found":
				deviationRow([d.kind, d.name, d.file]);
				break;
			case "wait-unlisted":
			case "wait-reserved":
			case "wait-unanswerable":
				deviationRow([d.kind, `${d.wait} (${d.flow})`, d.file]);
				break;
			case "reaction-unowned":
				deviationRow([d.kind, `${d.fact} (${d.flow})`, d.file]);
				break;
			case "reaction-started":
				deviationRow([d.kind, `${d.started} (${d.flow})`, d.file]);
				break;
			case "page-tool-unknown":
				deviationRow([d.kind, `${d.tool} (${d.page})`, d.file]);
				break;
			case "page-stream-undeclared":
				deviationRow([d.kind, `${d.flow} (${d.page})`, d.file]);
				break;
			case "page-not-found":
				deviationRow([d.kind, d.page, d.file]);
				break;
			case "page-call-unknown":
				deviationRow([d.kind, `${d.surface} (${d.page})`, d.file]);
				break;
			case "module-not-found":
				deviationRow([d.kind, d.module, d.path]);
				break;
			case "purpose-missing":
				deviationRow([d.kind, d.module, d.file]);
				break;
			case "table-not-found":
				deviationRow([d.kind, d.name, d.file]);
				break;
			case "table-unowned":
				deviationRow([d.kind, d.table, d.file]);
				break;
			case "table-owned-twice":
				deviationRow([d.kind, `${d.table} (${d.modules.join(", ")})`, d.file]);
				break;
			case "relation-noted":
				deviationRow([d.kind, `${d.table} to ${d.to}`, d.file]);
				break;
			case "undeclared-eval":
				deviationRow([d.kind, d.name, d.file]);
				break;
			case "template-hole-unslotted":
				deviationRow([d.kind, `${d.name} {{${d.hole}}}`, d.file]);
				break;
			case "eval-file-missing":
			case "eval-flow-unknown":
			case "eval-cases-refused":
				deviationRow([d.kind, d.eval, d.file]);
				break;
			case "adapter-uncontracted":
				deviationRow([d.kind, `${d.adapter} (${d.port})`, d.file]);
				break;
			case "table-shape-missing":
				deviationRow([d.kind, shapePiece(d), d.file]);
				break;
			case "table-unheld":
				deviationRow([d.kind, d.table, d.file]);
				break;
			case "retention-refused":
				deviationRow([d.kind, d.name, d.file]);
				break;
			case "facts-unlisted":
				deviationRow([d.kind, d.module, d.file]);
				break;
			case "upcaster-missing":
				deviationRow([d.kind, `${d.fact}@${d.from}`, d.file]);
				break;
			case "undeclared-page":
				deviationRow([d.kind, d.page, d.file]);
				break;
			case "write-outside-owner":
				deviationRow([d.kind, `${d.op} ${d.table} (${d.owner})`, d.file]);
				break;
			case "write-misplaced":
			case "write-at-once":
				deviationRow([d.kind, `${d.op} ${d.table}`, d.file]);
				break;
			case "read-misplaced":
				deviationRow([d.kind, d.table, d.file]);
				break;
			case "surface-outside-module":
				deviationRow([d.kind, surfaceName(d.name, d.binding), d.file]);
				break;
			case "route-registered-twice":
				deviationRow([d.kind, d.name, d.file]);
				break;
			case "page-outside-base":
				deviationRow([d.kind, d.path, d.file]);
				break;
		}
	}
	const moduleNames = new Set(manifest.modules.map((m) => m.name));
	const entryPointsOf = new Map<string, string[]>();
	for (const e of manifest.entryPoints ?? []) {
		const owner = moduleOf(holders, e.file);
		if (owner !== undefined && moduleNames.has(owner)) {
			entryPointsOf.set(owner, [...(entryPointsOf.get(owner) ?? []), e.name]);
		} else unmanagedRows.push({ row: [e.kind, e.name, e.file] });
	}
	const withEntryPoints = entryPointsOf.size > 0;
	const coverOf = coverer(manifest);
	const exportedBy = new Map<string, string[]>();
	for (const e of manifest.entryPoints ?? []) {
		const files = new Map<string, number>();
		for (const f of e.exports ?? []) {
			const cover = coverOf(f);
			if (cover?.by === "module")
				files.set(cover.module, (files.get(cover.module) ?? 0) + 1);
		}
		for (const [m, n] of files)
			exportedBy.set(m, [
				...(exportedBy.get(m) ?? []),
				`${e.name} (${n} file${n === 1 ? "" : "s"})`,
			]);
	}
	const withExported = exportedBy.size > 0;
	for (const s of report?.undeclaredInUnmanaged ?? []) {
		unmanagedRows.push({
			row: [s.kind, surfaceName(s.name, s.binding), s.file],
		});
	}

	const withReadModels = manifest.modules.some(
		(m) => (m.readModels ?? []).length > 0,
	);
	const withFlows =
		manifest.modules.some((m) => (m.flows ?? []).length > 0) ||
		(report?.deviations ?? []).some(
			(d) =>
				d.kind === "undeclared-flow" ||
				d.kind === "flow-unlisted" ||
				d.kind === "wait-unlisted" ||
				d.kind === "wait-reserved" ||
				d.kind === "wait-unanswerable" ||
				d.kind === "reaction-unowned" ||
				d.kind === "reaction-started",
		);
	const shown: CheckName[] = [...CHECKS];
	if (withReadModels) shown.push(READ_MODELS_KEPT);
	if (withFlows) shown.push(FLOWS_DECLARED);
	const withPageTools =
		pages.some((p) => p.tools.length > 0) ||
		(report?.deviations ?? []).some((d) => d.kind === "page-tool-unknown");
	if (withPageTools) shown.push(PAGE_TOOLS_RESOLVED);
	const withPageStreams =
		pages.some((p) => p.streams !== undefined) ||
		(report?.deviations ?? []).some((d) => d.kind === "page-stream-undeclared");
	if (withPageStreams) shown.push(PAGE_STREAMS_DECLARED);
	const declaresEvals = manifest.modules.some(
		(m) => (m.evals ?? []).length > 0,
	);
	const withEvals =
		declaresEvals ||
		(report?.deviations ?? []).some((d) => EVAL_KINDS.includes(d.kind));
	if (withEvals) shown.push(EVALS_DECLARED);
	const holdsTemplates = manifest.modules.some(
		(m) => (m.templates ?? []).length > 0,
	);
	if (
		holdsTemplates ||
		(report?.deviations ?? []).some((d) => TEMPLATE_KINDS.includes(d.kind))
	) {
		shown.push(TEMPLATES_DECLARED);
	}
	const holdsCommands = manifest.modules.some(
		(m) => (m.commands ?? []).length > 0,
	);
	const takesRead = manifest.modules.some(
		(m) => Object.keys(m.takes ?? {}).length > 0,
	);
	const moduleOfFile = coverer(manifest);
	const takers = (name: string) =>
		manifest.modules.flatMap((m) =>
			Object.entries(m.takes ?? {})
				.filter(([, targets]) =>
					targets.some((t) => {
						const cover = moduleOfFile(t);
						return cover?.by === "module" && cover.module === name;
					}),
				)
				.map(([file]) => file),
		);
	const filesCounted = (m: ManifestModule): string[] =>
		m.takes === undefined
			? [list([]), list([])]
			: [
					`${takers(m.name).length}`,
					`${new Set(Object.values(m.takes).flat()).size}`,
				];
	const librariesOf = (m: ManifestModule): string[] =>
		[...new Set((m.services ?? []).flatMap((s) => s.libraries ?? []))].sort(
			compareText,
		);
	const holdsLibraries = manifest.modules.some(
		(m) => librariesOf(m).length > 0,
	);
	const declaresPorts = manifest.modules.some(
		(m) => (m.ports ?? []).length > 0,
	);
	if (
		declaresPorts ||
		(report?.deviations ?? []).some((d) => PORT_KINDS.includes(d.kind))
	) {
		shown.push(PORTS_CONTRACTED);
	}
	const portsOf = (m: ManifestModule): string =>
		list(
			(m.ports ?? []).map((p) => {
				const n = p.adapters.length;
				const k = p.adapters.filter(
					(a) => adapterState(a) === "uncontracted",
				).length;
				const counts = k === 0 ? "" : ` · ${k} uncontracted`;
				return `${p.name} (${n} adapter${n === 1 ? "" : "s"}${counts})`;
			}),
		);
	const commandsOf = (m: ManifestModule): string =>
		list((m.commands ?? []).map((x) => x.name));
	const templatesOf = (m: ManifestModule): string =>
		list(
			(m.templates ?? []).map((t) => {
				if (t.files === undefined) return t.name;
				const n = Object.keys(t.files).length;
				const slots =
					t.slots === undefined
						? ""
						: `; slots ${t.slots.length === 0 ? "none" : t.slots.join(", ")}`;
				return `${t.name} (${n} file${n === 1 ? "" : "s"}${slots})`;
			}),
		);
	const evalsOf = (m: ManifestModule): string =>
		list(
			(m.evals ?? []).map((e) =>
				evalText(
					e.name,
					evals?.find((x) => x.module === m.name && x.name === e.name),
					evals !== undefined,
				),
			),
		);
	const checkRuns = (state: CheckVerdict, name: string): Run[] =>
		state === "holds"
			? [
					{ text: marks.holds, tone: "holds" },
					{ text: " " },
					{ text: name, tone: "label" },
				]
			: [{ text: `${marks[state]} ${name}`, tone: state }];
	const checks = (m: { name: string }): Run[] =>
		shown.flatMap((c, i) => [
			...(i === 0 ? [] : [{ text: ", " }]),
			...checkRuns(
				checkVerdict(report, c, failed.get(m.name)?.has(c) === true),
				c,
			),
		]);

	const withAccess = surfaces.some((s) => s.access !== undefined);
	const admitsOf = admitsByOffer(manifest);
	const clientRows = manifest.clients.some((c) =>
		failed.has(`client:${c.name}`),
	)
		? sortRows(
				manifest.clients.map((c) => [
					c.name,
					c.path,
					checks({ name: `client:${c.name}` }),
				]),
			)
		: [];
	const moduleRows = sortRows(
		manifest.modules.map((m) => [
			m.name,
			m.layer,
			list(m.entities.map((e) => e.name)),
			list(m.surfaces.map((s) => s.name)),
			...(withAccess ? [accessCounts(m, admitsOf)] : []),
			list(m.pages),
			list(m.tables),
			...(withReadModels ? [readModelCounts(m)] : []),
			...(declaresPorts ? [portsOf(m)] : []),
			...(declaresEvals ? [evalsOf(m)] : []),
			...(withEntryPoints ? [list(entryPointsOf.get(m.name) ?? [])] : []),
			...(withExported ? [list(exportedBy.get(m.name) ?? [])] : []),
			...(holdsTemplates ? [templatesOf(m)] : []),
			...(holdsCommands ? [commandsOf(m)] : []),
			...(holdsLibraries ? [list(librariesOf(m))] : []),
			...(takesRead ? filesCounted(m) : []),
			checks(m),
		]),
	);

	const priceRows = sortRows(
		manifest.modules.flatMap((m) =>
			(m.ports ?? []).flatMap((p) =>
				p.adapters.flatMap((a): Cell[][] => {
					const adapter = `${p.name}.${a.name}`;
					if (a.rates === undefined) return [];
					return a.rates === "in code"
						? [[adapter, EMPTY, ratesText(a.rates)]]
						: a.rates.map(({ model, price }) => [adapter, model, price]);
				}),
			),
		),
	);

	const bound = manifest.modules.some((m) =>
		(m.ports ?? []).some((p) => p.variable !== undefined),
	);
	const portRows = sortRows(
		manifest.modules.flatMap((m) =>
			(m.ports ?? []).map((p) => {
				const adapters: Cell =
					p.adapters.length === 0
						? EMPTY
						: [...p.adapters]
								.sort(
									(a, b) =>
										compareText(a.module, b.module) ||
										compareText(a.name, b.name),
								)
								.flatMap((a, i): Run[] => [
									...(i === 0 ? [] : [{ text: ", " }]),
									{
										text: `${a.name} (${[a.module, ...(a.packages ?? [])].join(" · ")}) `,
									},
									{
										text: marks[ADAPTER_MARK[adapterState(a)]],
										tone: ADAPTER_MARK[adapterState(a)],
									},
								]);
				const failing = (report?.deviations ?? []).some(
					(d) => d.kind === "adapter-uncontracted" && d.port === p.name,
				);
				const state = checkVerdict(report, PORTS_CONTRACTED, failing);
				return [
					p.name,
					m.name,
					`${p.file} · ${list(p.members)}`,
					p.contract,
					adapters,
					...(bound
						? [
								p.variable === undefined
									? EMPTY
									: `${p.variable} · ${list(p.gateways ?? [])}`,
							]
						: []),
					checkRuns(state, PORTS_CONTRACTED),
				];
			}),
		),
	);

	const marksOf = (g: Gateway): string => {
		const marks = [
			...(g.sends === true ? ["sends"] : []),
			...(g.delivery === undefined ? [] : ["delivered"]),
			...(g.webhook === undefined
				? []
				: [`received as ${SCHEME_WORDS[g.webhook.scheme]} signs`]),
			...(g.atStart === true ? ["called at the server's start"] : []),
			...(g.inHealth === true ? ["asked by the server's health"] : []),
		];
		return marks.length === 0 ? "" : ` (${marks.join(", ")})`;
	};
	const reached = new Map<string | undefined, string[]>();
	for (const g of manifest.modules.flatMap((m) => m.gateways ?? [])) {
		reached.set(g.reaches, [
			...(reached.get(g.reaches) ?? []),
			`${g.module}.${g.name}${marksOf(g)}`,
		]);
	}
	const systemRows: Cell[][] = [...reached]
		.sort(([a], [b]) =>
			a === undefined ? 1 : b === undefined ? -1 : compareSystems(a, b),
		)
		.map(([system, gateways]) => [
			system ?? NOT_NAMED,
			list([...gateways].sort(compareText)),
		]);

	const unmanagedSorted = unmanagedRows
		.map(({ row: [kind = "", name = "", path = ""], tone }) => ({
			kind,
			name,
			path,
			tone,
		}))
		.sort(
			(a, b) =>
				compareText(
					a.name === EMPTY ? "" : a.name,
					b.name === EMPTY ? "" : b.name,
				) ||
				compareText(a.kind, b.kind) ||
				compareText(a.path, b.path),
		)
		.map((r): Cell[] => [
			r.tone === undefined ? r.kind : [{ text: r.kind, tone: r.tone }],
			r.name,
			r.path,
		]);

	const storeRows = sortRows(
		manifest.stores.map((store) => [
			store.name,
			store.engine,
			list(store.tables.map((t) => t.name)),
		]),
	);
	const platformRows = sortRows(
		manifest.modules
			.filter(isPlatform)
			.map((m) => [m.name, m.layer, m.purpose?.trim() || "-"]),
	);
	const inputRows = manifest.modules
		.flatMap((m) => m.flows ?? [])
		.sort((a, b) => compareText(a.name, b.name))
		.flatMap(({ name, input }): Cell[][] =>
			input === undefined
				? []
				: typeof input === "string" || Object.keys(input).length === 0
					? [[name, "-", inputWords(input)]]
					: Object.entries(input).map(([field, schema]) => [
							name,
							field,
							schema,
						]),
		);
	const marked = (holder: string, at: string, marks: FieldMarks | undefined) =>
		Object.entries(marks ?? {}).map(([field, mark]) => [
			holder,
			at,
			field,
			markWords(mark),
		]);
	const markRows = sortRows([
		...manifest.modules.flatMap((m) => [
			...m.entities.flatMap((e) =>
				(e.facts ?? []).flatMap((f) =>
					marked(`entity ${e.name}`, f.name, f.marks),
				),
			),
			...(m.flows ?? []).flatMap((f) => [
				...marked(`flow ${f.name}`, "input", f.marks),
				...Object.entries(f.waits ?? {}).flatMap(([wait, rule]) =>
					marked(`flow ${f.name}`, `wait ${wait}`, rule.marks),
				),
			]),
		]),
		...manifest.stores.flatMap((s) =>
			s.tables.flatMap((t) => marked(`table ${t.name}`, EMPTY, t.marks)),
		),
	]);
	const migrationRows = sortRows(
		manifest.modules
			.flatMap((m) => m.flows ?? [])
			.flatMap((f) =>
				Object.entries(f.migrations ?? {}).map(([from, way]) => [
					f.name,
					from,
					f.version ?? "the run time's",
					MIGRATION_WORDS[way],
				]),
			),
	);
	const gateRows = sortRows(
		manifest.modules.flatMap((m) => {
			const by = (gate: ServiceGate) =>
				list(
					(m.services ?? [])
						.filter((v) => v.gate === gate)
						.map((v) => v.name)
						.sort(compareText),
				);
			return m.gate === undefined &&
				!(m.services ?? []).some((v) => v.gate !== undefined)
				? []
				: [[m.name, m.gate ?? EMPTY, by("gated"), by("open")]];
		}),
	);
	const standingRows = sortRows(
		manifest.modules.flatMap((m) =>
			(m.flows ?? [])
				.filter((f) => f.standing === true)
				.map((f) => [f.name, m.name]),
		),
	);
	const columnRows = manifest.stores.flatMap((store) =>
		store.tables.flatMap((t) =>
			t.columns === undefined
				? []
				: [[t.name, store.name, list(t.columns.map(columnText))]],
		),
	);
	type Table = readonly [
		string,
		readonly string[],
		readonly (readonly Cell[])[],
	];
	const tables: readonly Table[] = [
		[
			"Entities",
			["entity", "module", "history", "surfaces", "pages", "tables"],
			entityRows,
		],
		["Facts", ["entity", "fact", "version", "fields"], factRows],
		[
			"Modules",
			[
				"module",
				"layer",
				"entities",
				"surfaces",
				...(withAccess ? ["access"] : []),
				"pages",
				"tables",
				...(withReadModels ? ["read models"] : []),
				...(declaresPorts ? ["ports"] : []),
				...(declaresEvals ? ["evals"] : []),
				...(withEntryPoints ? ["entry points"] : []),
				...(withExported ? ["exported by"] : []),
				...(holdsTemplates ? ["templates"] : []),
				...(holdsCommands ? ["commands"] : []),
				...(holdsLibraries ? ["libraries"] : []),
				...(takesRead ? ["taken by", "takes"] : []),
				"checks",
			],
			moduleRows,
		],
		["Inputs", ["flow", "field", "schema"], inputRows],
		["Migrations", ["flow", "from", "to", "how"], migrationRows],
		["Flows the worker begins", ["flow", "module"], standingRows],
		["Gate", ["module", "gate", "gated", "open"], gateRows],
		["Personal data", ["held by", "at", "field", "whose"], markRows],
		[
			"How long a person's data is kept",
			["kind", "kept"],
			(manifest.retentions ?? []).map((r) => [r.name, r.kept]),
		],
		["Platform", ["part", "layer", "purpose"], platformRows],
		[
			"Ports",
			[
				"port",
				"module",
				"interface",
				"contract",
				"adapters",
				...(bound ? ["binding"] : []),
				"checks",
			],
			declaresPorts ? portRows : [],
		],
		["Prices", ["adapter", "model", "credits per 1M tokens"], priceRows],
		["Outside systems", ["system", "gateways"], systemRows],
		["Clients", ["client", "path", "checks"], clientRows],
		["Stores", ["store", "engine", "tables"], storeRows],
		["Tables", ["table", "store", "columns"], columnRows],
		["Unmanaged", ["kind", "name", "path"], unmanagedSorted],
		[
			"Config",
			["name", "secret", "read by"],
			(manifest.config ?? []).map((v) => [
				v.name,
				v.secret ? "secret" : "plain",
				list(v.readBy),
			]),
		],
		[
			"Request stack",
			["#", "kind", "registers", "at"],
			(manifest.requestStack ?? []).map((e, i) => [
				String(i + 1),
				e.kind,
				e.from === undefined ? e.name : `${e.name} (${e.from})`,
				`${e.file}:${e.line}`,
			]),
		],
		[
			"Callers written in code",
			["caller", "at"],
			(manifest.callers ?? []).map((c) => [
				describeCaller(c),
				`${c.file}:${c.line}`,
			]),
		],
		[
			"Files taking the database client",
			["takes", "file"],
			(manifest.databaseTakers ?? []).map((t) => [
				describeDatabaseTaker(t),
				t.file,
			]),
		],
		[
			"Policy versions",
			["policy", "module", "asks", "version", "holds", "text"],
			(manifest.policies ?? []).flatMap((p) =>
				p.versions.map((v) => [
					p.name,
					p.module,
					p.asks,
					String(v.version),
					describePolicyVersion(v),
					v.text,
				]),
			),
		],
	];
	const blocks = tables
		.filter(([, , rows]) => rows.length > 0)
		.map(([title, header, rows]) => table(title, header, rows, paint));
	const unresolved = (report?.unresolved ?? []).map(
		(u) => `unresolved: ${u.file} -> ${u.specifier}`,
	);
	if (unresolved.length > 0) blocks.push(unresolved.join("\n"));
	const into = (report?.importsIntoUnmanaged ?? []).map(
		(e) =>
			`into unmanaged: ${e.file} -> ${e.specifier}${e.module === null ? "" : ` (${e.module})`}`,
	);
	if (into.length > 0) blocks.push(into.join("\n"));
	const excused = (report?.excused ?? []).map(
		(e) => `excused: ${e.table} ${e.op} ${e.file}: ${e.why}`,
	);
	if (excused.length > 0) blocks.push(excused.join("\n"));
	const optedOut = optOutsOf(manifest).flatMap((o) => [
		`opted out: ${o.file} ${o.hash.slice(0, 12)}: ${o.why}`,
		...(report?.excusedLines ?? [])
			.filter((l) => l.file === o.file)
			.map((l) => `  excuses ${l.form}: ${l.text}`),
	]);
	if (optedOut.length > 0) blocks.push(optedOut.join("\n"));
	const unwritten = (report?.unwritten ?? []).map(
		(u) => `unwritten: ${describeUnwritten(u)}`,
	);
	if (unwritten.length > 0) blocks.push(unwritten.join("\n"));
	const unaccepted = (report?.unaccepted ?? []).map(
		(e) => `no accepted result: ${describeUnaccepted(e, { accept: true })}`,
	);
	if (unaccepted.length > 0) blocks.push(unaccepted.join("\n"));
	return `${blocks.join("\n\n")}\n`;
}
