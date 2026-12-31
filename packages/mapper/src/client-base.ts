import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { placeUnder } from "./layout.js";
import type { ReadPage } from "./readers/pages/rule.js";
import type { UnreadText } from "./readers/prisma.js";
import type { ReadRoute } from "./reading.js";
import { isUnder, normalisePath } from "./tree.js";
import type { Client, ClientForm } from "./vocabulary.js";

export const AT_ROOT: readonly ClientForm[] = ["ssr"];

export const BASE_SHAPE = /^\/$|^(\/[a-z0-9-]+)+$/;

export type PageOutsideBase = {
	file: string;
	client: string;
	base: string;
	path: string;
};

export const BASE_FORM = 'export const BASE: string = "</p>";';

const BASE_LINE = /^export const BASE: string = (["'])([^"']*)\1;?$/m;

export function webProvider(name: string): string {
	return placeUnder("web", "source", { client: name });
}

export function baseIn(text: string): string | undefined {
	const base = BASE_LINE.exec(text)?.[2];
	return base !== undefined && BASE_SHAPE.test(base) ? base : undefined;
}

export function isUnderBase(path: string, base: string): boolean {
	return isUnder(path, base === "/" ? "" : base);
}

export function basesOverlap(a: string, b: string): boolean {
	return (
		a === b ||
		(a !== "/" && b !== "/" && (isUnderBase(a, b) || isUnderBase(b, a)))
	);
}

export function readBases(
	root: string,
	service: string,
	clients: readonly Client[],
	pages: readonly ReadPage[],
): {
	bases: Map<string, string>;
	unread: UnreadText[];
	routes: ReadRoute[];
	outside: PageOutsideBase[];
} {
	const bases = new Map<string, string>();
	const files = new Map<string, string>();
	const unread: UnreadText[] = [];
	const outside: PageOutsideBase[] = [];
	const routes = new Map<string, ReadRoute>();
	for (const c of clients) {
		const file = posix.join(
			service,
			placeUnder("web", "service", { client: c.name }),
		);
		if (!existsSync(join(root, file))) continue;
		const text = readFileSync(join(root, file), "utf8");
		const base = AT_ROOT.includes(c.form) ? "/" : baseIn(text);
		if (base === undefined) {
			unread.push({ file, text: `the client ${c.name}'s base`, form: "base" });
			continue;
		}
		for (const [other, at] of bases) {
			if (!basesOverlap(at, base)) continue;
			const inner = at.length > base.length ? at : base;
			const name = `${inner === "/" ? "" : inner}/*`;
			for (const f of [files.get(other) ?? file, file]) {
				routes.set(`${f}\u0000${name}`, { file: f, name });
			}
		}
		bases.set(c.name, base);
		files.set(c.name, file);
		for (const p of pages) {
			if (
				isUnder(normalisePath(p.client), normalisePath(c.path)) &&
				!isUnderBase(p.path, base)
			) {
				outside.push({
					file: p.resolved.helper,
					client: c.name,
					base,
					path: p.path,
				});
			}
		}
	}
	return { bases, unread, routes: [...routes.values()], outside };
}
