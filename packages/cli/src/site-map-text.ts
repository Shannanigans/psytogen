import { type Painter, PLAIN, type Tone } from "@psytogen/mapper";
import type { SiteMapEntry, SiteMapNode, SiteMapPage } from "./site-map.js";

type Line = { tree: string; page: SiteMapPage | undefined };

function names(values: readonly string[]): string {
	return values.length === 0 ? "-" : values.join(" · ");
}

function header(entry: SiteMapEntry): string {
	if (entry.client === null) {
		return `client: ${entry.name}  ·  under no declared client`;
	}
	const c = entry.client;
	const base = c.base === undefined ? "" : `  ·  base ${c.base}`;
	return `client: ${c.name}  ·  form ${c.form}${base}  ·  layer ${c.layer}  ·  path ${c.path}`;
}

function nodeLines(
	node: SiteMapNode,
	prefix: string,
	last: boolean,
	out: Line[],
): void {
	const tree = `${prefix}${last ? "└── " : "├── "}${node.path}`;
	const under = `${prefix}${last ? "    " : "│   "}`;
	const [first, ...more] = node.pages;
	out.push({ tree, page: first });
	for (const page of more) {
		out.push({ tree: node.children.length > 0 ? `${under}│` : under, page });
	}
	node.children.forEach((child, i) => {
		nodeLines(child, under, i === node.children.length - 1, out);
	});
}

function entryLines(entry: SiteMapEntry): Line[] {
	const out: Line[] = [];
	if (entry.root !== null) nodeLines(entry.root, "", true, out);
	return out;
}

function renderText(page: SiteMapPage): string {
	return page.render === undefined ? "" : `render: ${page.render}`;
}

function accessText(page: SiteMapPage): string {
	return page.accessRead === undefined ? "" : `access: ${page.accessRead}`;
}

function widest(values: readonly string[]): number {
	return Math.max(0, ...values.map((v) => v.length));
}

const STATUS_TONE: Readonly<Record<SiteMapPage["status"], Tone | undefined>> = {
	"declared and sighted": undefined,
	"sighted, not declared": "fails",
	"declared, not sighted": "fails",
	declared: "notRun",
};

function entryText(entry: SiteMapEntry, paint: Painter): string {
	const lines = entryLines(entry);
	const pages = lines.filter(
		(l): l is { tree: string; page: SiteMapPage } => l.page !== undefined,
	);
	const withAccess = pages.some((l) => accessText(l.page) !== "");
	const withStreams = pages.some((l) => l.page.streams !== undefined);
	const withRender = pages.some((l) => l.page.render !== undefined);
	const cellsOf = (page: SiteMapPage, tree: string): string[] => [
		tree,
		page.name,
		`reads: ${names(page.reads)}`,
		...(withStreams
			? [page.streams === undefined ? "" : `streams: ${names(page.streams)}`]
			: []),
		`tools: ${names(page.tools)}`,
		...(withRender ? [renderText(page)] : []),
		...(withAccess ? [accessText(page)] : []),
	];
	const columns = pages.map((l) => cellsOf(l.page, l.tree));
	const widths = (columns[0] ?? []).map((_, i) =>
		widest(columns.map((c) => c[i] ?? "")),
	);
	const text = lines.map((l) => {
		if (l.page === undefined) return l.tree;
		const cells = cellsOf(l.page, l.tree).map((c, i) =>
			c.padEnd(widths[i] ?? 0),
		);
		if (l.page.status !== "declared and sighted") {
			const tone = STATUS_TONE[l.page.status];
			cells.push(
				tone === undefined ? l.page.status : paint(l.page.status, tone),
			);
		}
		const resolved = l.page.resolved;
		if (resolved !== undefined) {
			cells.push(`resolved from ${resolved.expression} in ${resolved.helper}`);
		}
		return cells.join("  ").trimEnd();
	});
	return [paint(header(entry), "bright"), ...text].join("\n");
}

export function siteMapText(
	entries: readonly SiteMapEntry[],
	{ paint = PLAIN }: { paint?: Painter } = {},
): string {
	if (entries.length === 0) return "";
	return `${entries.map((e) => entryText(e, paint)).join("\n\n")}\n`;
}
