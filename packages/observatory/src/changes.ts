import {
	type CheckOutput,
	coverer,
	type DiffOutput,
	type DiffSide,
	type ExcusedLine,
	type Manifest,
	unionOf,
} from "@psytogen/mapper";
import { type CardKind, laneId, type MapModel, MODULE_CARDS } from "./kinds.js";
import { mapModel } from "./map.js";
import { type Answered, failedAs, readAs } from "./reading.js";

export type ChangeMark = "added" | "removed" | "changed";

export type ChangeLine = {
	readonly mark: ChangeMark;
	readonly text: string;
	readonly path?: readonly string[];
};

export type MarkedLine = {
	readonly mark: ChangeMark;
	readonly text: string;
	readonly card?: string;
	readonly lane?: string;
};

export type Compared = {
	readonly name: string;
	readonly commit: string;
	readonly head: string | null;
};

export type Changes = Compared & {
	readonly newer: string | null;
	readonly cards: Readonly<Record<string, ChangeMark>>;
	readonly connectors: Readonly<Record<string, ChangeMark>>;
	readonly lanes: Readonly<Record<string, ChangeMark>>;
	readonly lines: readonly MarkedLine[];
};

const COLLECTIONS: Readonly<Record<string, CardKind>> = {
	surfaces: "surface",
	services: "service",
	flows: "flow",
	repositories: "repository",
	entities: "entity",
	readModels: "read-model",
	ports: "port",
	templates: "template",
	commands: "command",
	gateways: "gateway",
};

function cardAt(
	path: readonly string[],
	model: MapModel,
): { readonly id: string; readonly whole: boolean } | undefined {
	const [top, name, field, item] = path;
	const named = (kind: CardKind, part: string | undefined) =>
		model.cards.find((c) => c.kind === kind && c.name === part)?.id;
	let id: string | undefined;
	let whole = false;
	if (top === "modules" && name !== undefined) {
		const kind = field === undefined ? undefined : COLLECTIONS[field];
		const moduleCard =
			model.cards.find((c) => MODULE_CARDS.has(c.kind) && c.name === name)
				?.id ?? `composition:${name}`;
		if (path.length === 2) {
			id = moduleCard;
			whole = true;
		} else if (kind !== undefined && item !== undefined) {
			id = `${kind}:${name}.${item}`;
			whole = path.length === 4;
		} else if (kind === undefined) id = moduleCard;
	} else if (top === "stores" && field === "tables") {
		id = named("table", item);
		whole = path.length === 4;
	} else if (top === "clients" && field === "pages" && item !== undefined) {
		id = `page:${name}.${item}`;
		whole = path.length === 4;
	} else if (top === "entryPoints") {
		id = named("entry-point", name);
		whole = path.length === 2;
	}
	return id !== undefined && model.cards.some((c) => c.id === id)
		? { id, whole }
		: undefined;
}

const laneAt = (
	path: readonly string[],
	model: MapModel,
): string | undefined => {
	const [top, name] = path;
	if (top === "requestStack") return model.project.stack?.lane;
	if (top !== "modules" || name === undefined || path.length !== 2)
		return undefined;
	const lane = laneId(name);
	return model.lanes.some((l) => l.id === lane) ? lane : undefined;
};

export function changesOf(
	diff: DiffOutput,
	lines: readonly ChangeLine[],
	compared: Compared,
): { readonly model: MapModel; readonly changes: Changes } {
	const model = mapModel(
		unionOf(diff.a.manifest, diff.b.manifest),
		diff.b.check,
	);
	const a = mapModel(diff.a.manifest, diff.a.check);
	const b = mapModel(diff.b.manifest, diff.b.check);
	const cards: Record<string, ChangeMark> = {};
	const lanes: Record<string, ChangeMark> = {};
	const marked = lines.map((line): MarkedLine => {
		const lane = line.path === undefined ? undefined : laneAt(line.path, model);
		if (lane !== undefined) {
			lanes[lane] = line.path?.[0] === "requestStack" ? "changed" : line.mark;
			return { mark: line.mark, text: line.text, lane };
		}
		const at = line.path === undefined ? undefined : cardAt(line.path, model);
		if (at === undefined) return { mark: line.mark, text: line.text };
		const mark = at.whole ? line.mark : "changed";
		if (cards[at.id] === undefined || mark !== "changed") cards[at.id] = mark;
		return { mark: line.mark, text: line.text, card: at.id };
	});
	const inA = new Set(a.cards.map((c) => c.id));
	const inB = new Set(b.cards.map((c) => c.id));
	for (const c of model.cards) {
		if (!inA.has(c.id)) cards[c.id] = "added";
		else if (!inB.has(c.id)) cards[c.id] = "removed";
	}
	const joinedA = new Set(a.connectors.map((c) => c.id));
	const joinedB = new Set(b.connectors.map((c) => c.id));
	const connectors: Record<string, ChangeMark> = {};
	for (const c of model.connectors) {
		if (!joinedA.has(c.id)) connectors[c.id] = "added";
		else if (!joinedB.has(c.id)) connectors[c.id] = "removed";
	}
	return {
		model,
		changes: {
			...compared,
			newer: diff.b.commit === null ? null : diff.b.ref,
			cards,
			connectors,
			lanes,
			lines: marked,
		},
	};
}

export type OptOutRow = {
	readonly file: string;
	readonly why: string;
	readonly hash: string;
	readonly lane?: string;
};

export type CoverageRead = {
	readonly managed: number;
	readonly total: number;
	readonly optedOut: number;
	readonly modules: readonly {
		readonly name: string;
		readonly lane: string;
		readonly managed: number;
		readonly optedOut: number;
	}[];
	readonly optOuts: readonly (OptOutRow & {
		readonly added: boolean;
		readonly excuses: readonly Pick<ExcusedLine, "form" | "text">[];
	})[];
	readonly against: Answered<
		Compared & { readonly removed: readonly OptOutRow[] }
	>;
};

const rowsOf = (manifest: Manifest): OptOutRow[] => {
	const coverOf = coverer(manifest);
	return Object.entries(manifest.optOuts ?? {})
		.sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
		.map(([file, { why, hash }]) => {
			const cover = coverOf(file);
			return {
				file,
				why,
				hash,
				...(cover?.by === "module" ? { lane: laneId(cover.module) } : {}),
			};
		});
};

export function coverageRead(
	manifest: Manifest,
	check: Pick<CheckOutput, "coverage"> & {
		readonly report: Pick<CheckOutput["report"], "excusedLines">;
	},
	base: Answered<Compared & { readonly side: Pick<DiffSide, "manifest"> }>,
): CoverageRead {
	const { managed, total, optedOut, modules } = check.coverage;
	const held =
		base.state === "failed"
			? undefined
			: new Set(Object.keys(base.read.side.manifest.optOuts ?? {}));
	const here = new Set(Object.keys(manifest.optOuts ?? {}));
	return {
		managed,
		total,
		optedOut,
		modules: modules.map((m) => ({
			name: m.name,
			lane: laneId(m.name),
			managed: m.managed,
			optedOut: m.optedOut,
		})),
		optOuts: rowsOf(manifest).map((r) => ({
			...r,
			added: held !== undefined && !held.has(r.file),
			excuses: (check.report.excusedLines ?? [])
				.filter((l) => l.file === r.file)
				.map(({ form, text }) => ({ form, text })),
		})),
		against:
			base.state === "failed"
				? failedAs(base.line)
				: readAs({
						name: base.read.name,
						commit: base.read.commit,
						head: base.read.head,
						removed: rowsOf(base.read.side.manifest).filter(
							(r) => !here.has(r.file),
						),
					}),
	};
}
