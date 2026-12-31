import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Manifest } from "../manifest.js";
import { compareText } from "../tree.js";
import { templateRootOf } from "../vocabulary.js";
import type { UnreadText } from "./prisma.js";
import type { ReaderUnit, UnitInput, UnitReading } from "./unit.js";

export type TemplateSighting = {
	module: string;
	name: string;
	directory: string;
	/** Sort the paths before use: an integer-like key comes first, however it was inserted. */
	files: Record<string, string>;
	hash: string;
	slots?: string[];
	file?: string;
	holes?: string[];
	importedBy?: string[];
};

export type TemplateReading = {
	templates: TemplateSighting[];
	unresolved: UnreadText[];
};

export const HOLE = /\{\{(\w+)\}\}/g;

export function sha256(data: string | Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

export function templateHash(files: Readonly<Record<string, string>>): string {
	return sha256(
		Object.keys(files)
			.sort(compareText)
			.map((path) => `${path}\0${files[path]}\n`)
			.join(""),
	);
}

function isDirectory(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

const AT_ROOT = "a file directly under a templates root belongs to no template";
const NO_TEMPLATE =
	"an entry that is no file or directory is not read as a template";
const NO_FILE =
	"an entry that is no file or directory is not read as a template's file";

export function sightTemplates(
	root: string,
	manifest: Manifest,
): TemplateReading {
	const templates: TemplateSighting[] = [];
	const unresolved: UnreadText[] = [];
	const modules = [...manifest.modules].sort(
		(a, b) => compareText(a.path, b.path) || compareText(a.name, b.name),
	);
	for (const m of modules) {
		const at = templateRootOf(m);
		const under = (name: string) => (at === "" ? name : `${at}/${name}`);
		if (!isDirectory(join(root, at))) continue;
		const entries = readdirSync(join(root, at), { withFileTypes: true }).sort(
			(a, b) => compareText(a.name, b.name),
		);
		for (const entry of entries) {
			const directory = under(entry.name);
			if (!entry.isDirectory()) {
				unresolved.push({
					file: directory,
					text: entry.isFile() ? AT_ROOT : NO_TEMPLATE,
				});
				continue;
			}
			const files: Record<string, string> = {};
			const holes = new Set<string>();
			const walk = (prefix: string): void => {
				const here = join(root, directory, prefix);
				for (const x of readdirSync(here, { withFileTypes: true })) {
					const path = prefix === "" ? x.name : `${prefix}/${x.name}`;
					if (x.isDirectory()) walk(path);
					else if (x.isFile()) {
						const bytes = readFileSync(join(here, x.name));
						files[path] = sha256(bytes);
						if (bytes.includes(0)) continue;
						for (const m of bytes.toString("utf8").matchAll(HOLE)) {
							holes.add(m[1] as string);
						}
					} else {
						unresolved.push({ file: `${directory}/${path}`, text: NO_FILE });
					}
				}
			};
			walk("");
			const sorted = Object.fromEntries(
				Object.keys(files)
					.sort(compareText)
					.map((path) => [path, files[path] as string]),
			);
			templates.push({
				module: m.name,
				name: entry.name,
				directory,
				files: sorted,
				hash: templateHash(sorted),
				slots: [...holes].sort(compareText),
			});
		}
	}
	unresolved.sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.text, b.text),
	);
	return { templates, unresolved };
}

function readTemplates(input: UnitInput): UnitReading {
	const { templates, unresolved } = sightTemplates(input.root, input.manifest);
	return {
		reading: {
			sightings: [],
			sessions: false,
			tables: [],
			pages: [],
			unresolved,
			writes: [],
			templates,
		},
		scope: { clients: [] },
	};
}

export const templates: ReaderUnit = { name: "templates", read: readTemplates };
