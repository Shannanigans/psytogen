import { createHash } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import type { Manifest, ManifestModule } from "../manifest.js";
import { sightTemplates, templateHash, templates } from "./templates.js";

const FIXTURE = fileURLToPath(
	new URL("../../fixtures/templates", import.meta.url),
);

const EMPTY =
	"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function module(
	name: string,
	path: string,
	more: Partial<ManifestModule> = {},
): ManifestModule {
	return {
		kind: "module",
		name,
		path,
		layer: "modules",
		imports: [],
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
		...more,
	};
}

function manifest(...modules: ManifestModule[]): Manifest {
	return {
		version: 3,
		service: { name: "fx", path: "" },
		layers: [],
		clients: [],
		stores: [],
		modules,
		unmanaged: { modules: [], files: [] },
	};
}

function scratch(files: Record<string, string>, run: (root: string) => void) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-templates-"));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(join(root, path, ".."), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		run(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function sha256(data: string | Buffer): string {
	return createHash("sha256").update(data).digest("hex");
}

const MAIL = "backend/src/modules/Mail";

describe("the unit templates", () => {
	test("the fixture: invoice and receipt read under Mail's default root, each file's sha-256 of its bytes, each template's the sha-256 of <path>\\0<hash>\\n in path order; the README directly under the root one unread line", () => {
		const read = sightTemplates(FIXTURE, manifest(module("Mail", MAIL)));
		const at = `${MAIL}/templates`;
		const bytes = (path: string) => readFileSync(join(FIXTURE, at, path));
		const receipt = {
			"body.md": sha256(bytes("receipt/body.md")),
			"parts/footer.md": sha256(bytes("receipt/parts/footer.md")),
			"subject.txt": sha256(bytes("receipt/subject.txt")),
		};
		expect(read.templates).toEqual([
			{
				module: "Mail",
				name: "invoice",
				directory: `${at}/invoice`,
				files: { "body.md": sha256(bytes("invoice/body.md")) },
				hash: "d8f49054b0c5ce6e186f2f994c2c8b7325a964dfd7ae4e7e7596709a1d460e8e",
				slots: [],
			},
			{
				module: "Mail",
				name: "receipt",
				directory: `${at}/receipt`,
				files: receipt,
				hash: "a83fe59841642f2c3c2aadc16071b9e78cf548f4b6fa1b098b94f373fdce5b30",
				slots: ["order"],
			},
		]);
		expect(templateHash(receipt)).toBe(
			sha256(
				Object.entries(receipt)
					.map(([path, hash]) => `${path}\0${hash}\n`)
					.join(""),
			),
		);
		expect(read.unresolved).toEqual([
			{
				file: `${at}/README.md`,
				text: "a file directly under a templates root belongs to no template",
			},
		]);
	});

	test("a nested directory is part of its template, a dot file is read, the path order is by code unit, whatever the order written, and its slots are its files' holes", () => {
		scratch(
			{
				"m/templates/set/b.txt": "b",
				"m/templates/set/.env.example": "KEY=\n",
				"m/templates/set/A/deep/x.ts": "export const x = {{x}};\n",
				"m/templates/set/a.txt": "a",
			},
			(root) => {
				const [only, ...rest] = sightTemplates(
					root,
					manifest(module("M", "m")),
				).templates;
				expect(rest).toEqual([]);
				expect(Object.keys(only?.files ?? {}).sort()).toEqual([
					".env.example",
					"A/deep/x.ts",
					"a.txt",
					"b.txt",
				]);
				expect(only?.files["A/deep/x.ts"]).toBe(
					sha256("export const x = {{x}};\n"),
				);
				expect(only?.slots).toEqual(["x"]);
				expect(only?.hash).toBe(
					sha256(
						[".env.example", "A/deep/x.ts", "a.txt", "b.txt"]
							.map((p) => `${p}\0${only?.files[p]}\n`)
							.join(""),
					),
				);
			},
		);
	});

	test("a file holding a NUL byte is hashed and is not text: a hole in it is no slot", () => {
		scratch(
			{
				"m/templates/set/logo.bin": "\u0000{{binary}}",
				"m/templates/set/a.txt": "{{x}}",
			},
			(root) => {
				const [only] = sightTemplates(
					root,
					manifest(module("M", "m")),
				).templates;
				expect(only?.files["logo.bin"]).toBe(sha256("\u0000{{binary}}"));
				expect(only?.slots).toEqual(["x"]);
			},
		);
	});

	test("a root that is no directory reads nothing: a root that does not exist, and one that is a file", () => {
		scratch({ "m/templates": "a file, not a directory" }, (root) => {
			for (const m of [module("M", "m"), module("N", "n")]) {
				expect(sightTemplates(root, manifest(m))).toEqual({
					templates: [],
					unresolved: [],
				});
			}
		});
	});

	test("a symbolic link is never followed: at the root it is one unread line and no template, inside a template one unread line and not hashed; the lines sorted by file", () => {
		scratch(
			{
				"m/templates/set/real.txt": "real",
				"outside/secret.txt": "secret",
			},
			(root) => {
				const at = "m/templates";
				symlinkSync(join(root, "outside"), join(root, at, "alias"));
				symlinkSync(join(root, "outside"), join(root, at, "set", "z-dir"));
				symlinkSync(
					join(root, "outside", "secret.txt"),
					join(root, at, "set", "b-file"),
				);
				const read = sightTemplates(root, manifest(module("M", "m")));
				expect(read.templates).toEqual([
					{
						module: "M",
						name: "set",
						directory: `${at}/set`,
						files: { "real.txt": sha256("real") },
						hash: templateHash({ "real.txt": sha256("real") }),
						slots: [],
					},
				]);
				expect(read.unresolved).toEqual([
					{
						file: `${at}/alias`,
						text: "an entry that is no file or directory is not read as a template",
					},
					{
						file: `${at}/set/b-file`,
						text: "an entry that is no file or directory is not read as a template's file",
					},
					{
						file: `${at}/set/z-dir`,
						text: "an entry that is no file or directory is not read as a template's file",
					},
				]);
			},
		);
	});

	test("an empty directory is a template with files {} and the empty text's hash", () => {
		scratch({ "m/templates/full/a.txt": "a" }, (root) => {
			mkdirSync(join(root, "m/templates/empty"));
			const read = sightTemplates(root, manifest(module("M", "m")));
			expect(read.templates[0]).toEqual({
				module: "M",
				name: "empty",
				directory: "m/templates/empty",
				files: {},
				hash: EMPTY,
				slots: [],
			});
			expect(templateHash({})).toBe(EMPTY);
		});
	});

	test("the unit's reading: its templates, every other list empty, no sessions, no client looked at", () => {
		expect(templates.name).toBe("templates");
		const plain = templates.read({
			root: FIXTURE,
			service: "backend",
			tree: { root: FIXTURE, files: [], external: [] },
			manifest: manifest(module("Mail", MAIL)),
			options: {},
		});
		expect(plain.scope).toEqual({ clients: [] });
		const { templates: read, unresolved, ...rest } = plain.reading;
		expect(read?.map((t) => t.name)).toEqual(["invoice", "receipt"]);
		expect(unresolved).toHaveLength(1);
		expect(rest).toEqual({
			sightings: [],
			sessions: false,
			tables: [],
			pages: [],
			writes: [],
		});
	});
});
