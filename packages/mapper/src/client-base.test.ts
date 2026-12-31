import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { baseIn, readBases } from "./client-base.js";
import type { ReadPage } from "./readers/pages/rule.js";
import type { Client, ClientForm } from "./vocabulary.js";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function root(providers: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-bases-"));
	made.push(dir);
	for (const [name, text] of Object.entries(providers)) {
		const file = join(dir, "backend/src/wiring/clients", name, "web.ts");
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, text);
	}
	return dir;
}

const client = (name: string, form: ClientForm = "spa"): Client => ({
	kind: "client",
	name,
	path: `clients/${name}`,
	layer: "client",
	form,
});

const page = (name: string, path: string): ReadPage => ({
	kind: "page",
	name: path,
	client: `clients/${name}/src`,
	path,
	reads: [],
	tools: [],
	resolved: { expression: "urls.x()", helper: `clients/${name}/src/urls.ts` },
});

const line = (base: string) => `export const BASE: string = "${base}";`;

const at = (name: string, text: string) => ({
	file: `backend/src/wiring/clients/${name}/web.ts`,
	text,
});

describe("a client's base", () => {
	test("a base in either quote, its semicolon there or not, is read; one opened in one quote and closed in the other is not", () => {
		expect(baseIn("export const BASE: string = '/b';\n")).toBe("/b");
		expect(baseIn("export const BASE: string = '/b'\n")).toBe("/b");
		expect(baseIn("export const BASE: string = '/b\";\n")).toBeUndefined();
	});

	test("an spa client's its provider's line, an ssr client's / by its form, one whose provider is no file none and no line", () => {
		const dir = root({ web: "", admin: `// x\n${line("/admin")}\n` });
		const read = readBases(
			dir,
			"backend",
			[client("web", "ssr"), client("admin"), client("gone")],
			[],
		);
		expect([...read.bases]).toEqual([
			["web", "/"],
			["admin", "/admin"],
		]);
		expect(read.unread).toEqual([]);
	});

	test("a provider stating its base any other way, or none: no base, one base line naming the client", () => {
		const other = {
			a: 'export const BASE = "/a";',
			c: "export const BASE: string = `/c`;",
			d: line("/D"),
			e: 'const BASE: string = "/e";',
		};
		const dir = root({
			...Object.fromEntries(
				Object.entries(other).map(([name, text]) => [name, `${text}\n`]),
			),
			f: "export const PREFIX = 1;\n",
		});
		const read = readBases(
			dir,
			"backend",
			[...Object.keys(other), "f"].map((name) => client(name)),
			[],
		);
		expect(read.bases.size).toBe(0);
		expect(read.unread).toEqual(
			[...Object.keys(other), "f"].map((name) => ({
				...at(name, `the client ${name}'s base`),
				form: "base",
			})),
		);
	});

	test("two bases overlapping, by the overlap add client refuses: the inner's <base>/* a route at both providers, once each, both bases read, no line; / beside another, and two apart, none", () => {
		const bases = {
			a: "/admin",
			b: "/admin",
			c: "/admin/ops",
			d: "/x/y",
			e: "/x",
			f: "/",
			g: "/admins",
		};
		const dir = root(
			Object.fromEntries(
				Object.entries(bases).map(([name, base]) => [name, line(base)]),
			),
		);
		const read = readBases(
			dir,
			"backend",
			Object.keys(bases).map((name) => client(name)),
			[],
		);
		expect(read.bases.size).toBe(7);
		const route = (name: string, path: string) => ({
			file: at(name, "").file,
			name: path,
		});
		expect(read.routes).toEqual([
			route("a", "/admin/*"),
			route("b", "/admin/*"),
			route("a", "/admin/ops/*"),
			route("c", "/admin/ops/*"),
			route("b", "/admin/ops/*"),
			route("d", "/x/y/*"),
			route("e", "/x/y/*"),
		]);
		expect(read.unread).toEqual([]);
	});

	test("a page read outside its client's base: one at its urls helper naming the client, the base and the path, and no line; a page under it, one of a client at /, and one of a client whose provider is no file, none", () => {
		const dir = root({ admin: line("/admin"), web: line("/") });
		const read = readBases(
			dir,
			"backend",
			[client("admin"), client("web"), client("gone")],
			[
				page("admin", "/admin"),
				page("admin", "/admin/orders/:id"),
				page("admin", "/adminx"),
				page("admin", "/orders"),
				page("web", "/anything"),
				page("gone", "/x"),
			],
		);
		const outside = (path: string) => ({
			file: "clients/admin/src/urls.ts",
			client: "admin",
			base: "/admin",
			path,
		});
		expect(read.outside).toEqual([outside("/adminx"), outside("/orders")]);
		expect(read.unread).toEqual([]);
	});
});
