import { expect, test } from "vitest";
import { clientPages } from "./client-pages.js";
import type { ManifestClient } from "./manifest.js";
import type { ReadPage } from "./readers/pages/rule.js";
import type { Page } from "./vocabulary.js";

const page = (client: string, name: string): Page => ({
	kind: "page",
	client,
	name,
	reads: [],
	tools: [],
});

const read = (client: string, name: string): ReadPage => ({
	kind: "page",
	client,
	name,
	reads: [],
	tools: [],
	path: `/${name}`,
	resolved: { expression: `path("${name}")`, helper: `${client}/paths.ts` },
});

const client = (
	name: string,
	path: string,
	pages: string[],
): ManifestClient => ({
	kind: "client",
	name,
	path,
	layer: "client",
	form: "spa",
	pages: pages.map((p) => page(name, p)),
});

test("each declared page is declared and sighted, or declared, not sighted, by a page of its name read under its most specific client; a page read and not declared is sighted, not declared, once; one under no client stray; a page of a client whose code was not read, or with no reader, declared", () => {
	const clients = [
		client("web", "web", ["home", "gone"]),
		client("admin", "web/admin", ["users"]),
	];
	const pages = [
		read("web/src", "home"),
		read("web/src", "receipt"),
		read("web/src", "receipt"),
		read("web/admin/src", "users"),
		read("web/admin/src", "gone"),
		read("tools/src", "lost"),
	];
	const paired = clientPages(clients, {
		pages,
		clients: ["web", "web/admin/"],
	});
	expect(
		paired.clients.map((c) => [
			c.client.name,
			c.pages.map((p) =>
				p.status === "sighted, not declared"
					? `${p.read.name}: ${p.status}`
					: `${p.declared.name}: ${p.status}${p.read === undefined ? "" : ` at ${p.read.path}`}`,
			),
		]),
	).toEqual([
		[
			"web",
			[
				"home: declared and sighted at /home",
				"gone: declared, not sighted",
				"receipt: sighted, not declared",
			],
		],
		[
			"admin",
			["users: declared and sighted at /users", "gone: sighted, not declared"],
		],
	]);
	expect(paired.stray.map((s) => [s.text, s.pages.map((p) => p.name)])).toEqual(
		[["tools/src", ["lost"]]],
	);
	const statuses = (read: Parameters<typeof clientPages>[1]) =>
		clientPages(clients, read).clients.flatMap((c) =>
			c.pages.map((p) => p.status),
		);
	expect(statuses({ pages, clients: ["web/admin"] })).toEqual([
		"declared and sighted",
		"declared",
		"sighted, not declared",
		"declared and sighted",
		"sighted, not declared",
	]);
	expect(statuses(null)).toEqual(["declared", "declared", "declared"]);
});
