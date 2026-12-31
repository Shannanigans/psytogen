import { readFileSync } from "node:fs";
import type { CheckOutput, Manifest, Painter } from "@psytogen/mapper";
import { describe, expect, test } from "vitest";
import {
	type SiteMapEntry,
	type SiteMapNode,
	type SiteMapPage,
	siteMap,
} from "./site-map.js";
import { siteMapText } from "./site-map-text.js";

const FIXTURES = new URL("../fixtures/site-map/", import.meta.url);

function read(name: string): string {
	return readFileSync(new URL(name, FIXTURES), "utf8");
}

function fixture(): { manifest: Manifest; check: CheckOutput } {
	return {
		manifest: JSON.parse(
			readFileSync(
				new URL(
					"../../mapper/src/fixtures/manifests/site-map.json",
					import.meta.url,
				),
				"utf8",
			),
		) as Manifest,
		check: JSON.parse(read("check.json")) as CheckOutput,
	};
}

function pagesOf(e: SiteMapEntry): SiteMapPage[] {
	const walk = (n: SiteMapNode): SiteMapPage[] => [
		...n.pages,
		...n.children.flatMap(walk),
	];
	return e.root === null ? [] : walk(e.root);
}

function entry(entries: SiteMapEntry[], name: string): SiteMapEntry {
	const e = entries.find((x) => x.name === name);
	if (e === undefined) throw new Error(`no entry ${name}`);
	return e;
}

function nodes(
	node: SiteMapNode | null,
	parent = "",
): [string, string, string[]][] {
	if (node === null) return [];
	return [
		[node.path, parent, node.pages.map((p) => p.name)],
		...node.children.flatMap((c) => nodes(c, node.path)),
	];
}

function statuses(e: SiteMapEntry): Record<string, string> {
	return Object.fromEntries(pagesOf(e).map((p) => [p.name, p.status]));
}

describe("the site map of the fixture", () => {
	test("one entry per declared client in manifest order, then the pages under no declared client", () => {
		const { manifest, check } = fixture();
		const entries = siteMap(manifest, check);
		expect(entries.map((e) => [e.name, e.client?.layer ?? null])).toEqual([
			["web", "client"],
			["kiosk", "client"],
			["admin/src", null],
		]);
		expect(entry(entries, "web").client).toEqual({
			name: "web",
			path: "client",
			layer: "client",
			form: "spa",
			base: "/",
		});
		expect(entry(entries, "kiosk")).toEqual({
			client: { name: "kiosk", path: "kiosk", layer: "client", form: "spa" },
			name: "kiosk",
			root: null,
		});
	});

	test("the tree, node by node: paths, parents and order", () => {
		const { manifest, check } = fixture();
		const web = entry(siteMap(manifest, check), "web");
		expect(nodes(web.root)).toEqual([
			["/", "", ["/"]],
			["/account", "/", ["/account"]],
			["/items", "/", []],
			["/items/:id", "/items", ["/items/:id"]],
			["/orders", "/", ["/orders"]],
			["/orders/:id", "/orders", ["/orders/:id"]],
			["/orders/:id/chat", "/orders/:id", ["/orders/:id/chat"]],
		]);
		expect(web.root?.segment).toBe("/");
		expect(web.root?.children.map((c) => c.segment)).toEqual([
			"account",
			"items",
			"orders",
		]);
	});

	test("each status on its page; each page's reads and tools", () => {
		const { manifest, check } = fixture();
		const entries = siteMap(manifest, check);
		const web = entry(entries, "web");
		expect(statuses(web)).toEqual({
			"/": "declared, not sighted",
			"/account": "declared, not sighted",
			"/orders": "declared and sighted",
			"/orders/:id": "declared, not sighted",
			"/orders/:id/chat": "sighted, not declared",
			"/items/:id": "sighted, not declared",
		});
		expect(pagesOf(web).filter((p) => p.path === "/orders")).toHaveLength(1);
		const byName = new Map(pagesOf(web).map((p) => [p.name, p]));
		expect(byName.get("/orders/:id")).toMatchObject({
			reads: ["Order", "Customer"],
			tools: ["orders.cancel", "orders.refund"],
		});
		expect(byName.get("/account")).toMatchObject({
			reads: ["Customer"],
			tools: ["account.update"],
		});
	});

	test("a resolved page is placed in the tree by its path and keeps its expression and helper", () => {
		const { manifest, check } = fixture();
		const web = entry(siteMap(manifest, check), "web");
		const at = nodes(web.root).find(([path]) => path === "/items/:id");
		expect(at).toEqual(["/items/:id", "/items", ["/items/:id"]]);
		const page = pagesOf(web).find((p) => p.name === "/items/:id");
		expect(page?.resolved).toEqual({
			expression: "urls.item(':id')",
			helper: "client/src/urls.ts",
		});
		expect(
			pagesOf(web)
				.filter((p) => p.resolved !== undefined)
				.map((p) => p.name),
		).toEqual(["/items/:id", "/orders/:id/chat"]);
	});

	test("the no-client entry holds the admin page, headed by the reader's client text", () => {
		const { manifest, check } = fixture();
		const admin = entry(siteMap(manifest, check), "admin/src");
		expect(admin.client).toBeNull();
		expect(admin.name).toBe("admin/src");
		expect(nodes(admin.root)).toEqual([
			["/", "", []],
			["/settings", "/", ["/settings"]],
		]);
		expect(statuses(admin)).toEqual({ "/settings": "sighted, not declared" });
	});

	test("with no check output every page is declared, and nothing is sighted", () => {
		const { manifest } = fixture();
		const entries = siteMap(manifest);
		expect(entries.map((e) => e.name)).toEqual(["web", "kiosk"]);
		const web = entry(entries, "web");
		expect(statuses(web)).toEqual({
			"/": "declared",
			"/account": "declared",
			"/orders": "declared",
			"/orders/:id": "declared",
		});
	});

	test("siteMapText equals expected.txt, written by hand before the code", () => {
		const { manifest, check } = fixture();
		expect(siteMapText(siteMap(manifest, check))).toBe(read("expected.txt"));
	});

	test("the text has a trailing newline and no line ending in a space", () => {
		const { manifest, check } = fixture();
		const text = siteMapText(siteMap(manifest, check));
		expect(text.endsWith("\n")).toBe(true);
		for (const line of text.split("\n")) expect(line).not.toMatch(/ $/);
		expect(siteMapText([])).toBe("");
	});

	test("painted on a TTY: each header bright, a status sighted, not declared or declared, not sighted fails, declared with no reader notRun, the rest ink; the runs taken out, the plain text", () => {
		const { manifest, check } = fixture();
		const paint: Painter = (text, tone) => `⟦${tone}⟧${text}⟦/⟧`;
		const cleaned = (text: string) => text.replace(/⟦[^⟧]*⟧/g, "");
		const text = siteMapText(siteMap(manifest, check), { paint });
		expect(cleaned(text)).toBe(read("expected.txt"));
		const lines = text.split("\n");
		const headers = lines.filter((l) => l.startsWith("⟦bright⟧"));
		expect(headers).toEqual([
			"⟦bright⟧client: web  ·  form spa  ·  base /  ·  layer client  ·  path client⟦/⟧",
			"⟦bright⟧client: kiosk  ·  form spa  ·  layer client  ·  path kiosk⟦/⟧",
			"⟦bright⟧client: admin/src  ·  under no declared client⟦/⟧",
		]);
		const failing = lines.filter((l) => l.includes("⟦fails⟧"));
		expect(failing).toHaveLength(6);
		expect(text).toContain("  ⟦fails⟧declared, not sighted⟦/⟧\n");
		expect(text).toContain(
			"  ⟦fails⟧sighted, not declared⟦/⟧  resolved from urls.item(':id') in client/src/urls.ts\n",
		);
		const rest = lines.filter(
			(l) => !headers.includes(l) && !failing.includes(l),
		);
		expect(rest.length).toBeGreaterThan(0);
		for (const line of rest) expect(line).not.toContain("⟦");
		const unread = siteMapText(siteMap(manifest), { paint });
		expect(unread).toContain("  ⟦notRun⟧declared⟦/⟧\n");
		expect(unread).not.toContain("⟦fails⟧");
		expect(cleaned(unread)).toBe(siteMapText(siteMap(manifest)));
	});
});

describe("the rules apart from the fixture", () => {
	const page = (name: string, path: string) => ({
		kind: "page" as const,
		name,
		client: "web",
		path,
		reads: [],
		tools: [],
	});
	const manifestWith = (
		pages: ReturnType<typeof page>[],
		clients: Manifest["clients"] = [],
	): Manifest => {
		const { manifest } = fixture();
		const web = manifest.clients[0];
		if (web === undefined) throw new Error("no web");
		return {
			...manifest,
			modules: manifest.modules.map((m) => ({ ...m, pages: [] })),
			clients: [{ ...web, pages }, ...clients],
		};
	};

	test("a page declaring streams: the page carries them, the text draws `streams:` between reads and tools in its entry only; a page declaring none has no such field", () => {
		const chat = {
			...page("Chat", "/orders/:id/chat"),
			streams: ["Order.ship"],
		};
		const m = manifestWith([page("Item", "/orders/:id"), chat]);
		const web = entry(siteMap(m), "web");
		const pages = pagesOf(web);
		expect(pages.find((p) => p.name === "Chat")?.streams).toEqual([
			"Order.ship",
		]);
		expect("streams" in (pages.find((p) => p.name === "Item") ?? {})).toBe(
			false,
		);
		const lines = siteMapText(siteMap(m)).split("\n");
		const line = (name: string) =>
			lines.find((l) => new RegExp(`\\s${name}\\s`).test(l)) ?? "";
		expect(line("Chat")).toMatch(/reads: -\s+streams: Order\.ship\s+tools: -/);
		expect(line("Item")).toMatch(/reads: -\s+tools: -/);
		expect(line("Item")).not.toContain("streams");
		const plain = siteMapText(
			siteMap(manifestWith([page("Item", "/orders/:id")])),
		);
		expect(plain).not.toContain("streams");
	});

	test("a page declaring render: the page carries it, the text draws `render:` after tools in its entry only, an empty cell for a page declaring none; no page declaring one, no such column", () => {
		const order = {
			...page("Order", "/orders/:id"),
			render: "server" as const,
		};
		const m = manifestWith([page("Item", "/items/:id"), order]);
		const pages = pagesOf(entry(siteMap(m), "web"));
		expect(pages.find((p) => p.name === "Order")?.render).toBe("server");
		expect("render" in (pages.find((p) => p.name === "Item") ?? {})).toBe(
			false,
		);
		const lines = siteMapText(siteMap(m)).split("\n");
		const line = (name: string) =>
			lines.find((l) => new RegExp(`\\s${name}\\s`).test(l)) ?? "";
		expect(line("Order")).toMatch(/tools: -\s+render: server/);
		expect(line("Item")).not.toContain("render");
		const plain = siteMapText(
			siteMap(manifestWith([page("Order", "/orders/:id")])),
		);
		expect(plain).not.toContain("render");
	});

	test("a segment no page sits at is a node with no page", () => {
		const m = manifestWith([page("Item", "/shop/items/:id")]);
		const web = entry(siteMap(m), "web");
		expect(nodes(web.root)).toEqual([
			["/", "", []],
			["/shop", "/", []],
			["/shop/items", "/shop", []],
			["/shop/items/:id", "/shop/items", ["Item"]],
		]);
	});

	test("a declared page without a leading `/` is placed under the root by its own text", () => {
		const m = manifestWith([page("Any", "*"), page("Items", "items/:id")]);
		const web = entry(siteMap(m), "web");
		expect(nodes(web.root)).toEqual([
			["/", "", []],
			["*", "/", ["Any"]],
			["/items", "/", []],
			["items/:id", "/items", ["Items"]],
		]);
	});

	test("siblings sort by segment by code unit", () => {
		const m = manifestWith([
			page("b", "/b"),
			page("B", "/B"),
			page("colon", "/:id"),
			page("a", "/a"),
		]);
		const web = entry(siteMap(m), "web");
		expect(web.root?.children.map((c) => c.segment)).toEqual([
			":id",
			"B",
			"a",
			"b",
		]);
	});

	test("a declared page no route was read for sits at its name, its path absent", () => {
		const talk = {
			kind: "page" as const,
			name: "talk",
			client: "web",
			reads: [],
			tools: [],
		};
		const web = entry(
			siteMap(manifestWith([talk as ReturnType<typeof page>])),
			"web",
		);
		expect(nodes(web.root)).toContainEqual(["talk", "/", ["talk"]]);
		expect(statuses(web)).toEqual({ talk: "declared" });
		expect(pagesOf(web).find((p) => p.name === "talk")?.path).toBeUndefined();
	});

	test("a declared page not named by its path text does not match the sighting at its path", () => {
		const { check } = fixture();
		const m = manifestWith([page("OrderList", "/orders")]);
		const web = entry(siteMap(m, check), "web");
		const at = nodes(web.root).find(([path]) => path === "/orders");
		expect(at?.[2]).toEqual(["OrderList", "/orders"]);
		expect(statuses(web)).toMatchObject({
			OrderList: "declared, not sighted",
			"/orders": "sighted, not declared",
		});
	});

	test("a sighted page goes to the most specific client its root lies under", () => {
		const { check } = fixture();
		const inner = {
			kind: "client" as const,
			name: "inner",
			path: "client/src",
			layer: "client",
			form: "spa" as const,
			pages: [],
		};
		const entries = siteMap(manifestWith([], [inner]), check);
		expect(pagesOf(entry(entries, "web"))).toEqual([]);
		expect(pagesOf(entry(entries, "inner"))).toHaveLength(3);
	});
});

describe("access on the site map", () => {
	function withAccess(read = "role:admin"): {
		manifest: Manifest;
		check: CheckOutput;
	} {
		const { manifest, check } = fixture();
		const supplied: Record<string, string> = { "/": "anyone" };
		const sighted: Record<string, string> = {
			"/orders": read,
			"/items/:id": "signed-in",
		};
		const reading = check.reading;
		if (reading == null) throw new Error("no reading");
		return {
			manifest: {
				...manifest,
				clients: manifest.clients.map((c) => ({
					...c,
					pages: c.pages.map((p) => {
						const access = supplied[p.name];
						return access === undefined
							? p
							: { ...p, access: access as "anyone" };
					}),
				})),
			},
			check: {
				...check,
				reading: {
					...reading,
					pages: reading.pages.map((p) => {
						const access = sighted[p.name];
						return access === undefined
							? p
							: { ...p, access: access as "anyone" };
					}),
				},
			},
		};
	}

	test("a declared page carries its access as read, as accessRead: the manifest page's, else its read page's of the same name; a sighted page its own; none carries access", () => {
		const { manifest, check } = withAccess();
		const web = entry(siteMap(manifest, check), "web");
		const byName = new Map(pagesOf(web).map((p) => [p.name, p]));
		expect(byName.get("/")).toMatchObject({ accessRead: "anyone" });
		expect(byName.get("/orders")).toMatchObject({ accessRead: "role:admin" });
		expect(byName.get("/items/:id")).toMatchObject({ accessRead: "signed-in" });
		expect(byName.get("/account")).not.toHaveProperty("accessRead");
		for (const p of byName.values()) expect(p).not.toHaveProperty("access");
	});

	test("the text form: access after tools, as read; an entry with none is unchanged", () => {
		const { manifest, check } = withAccess();
		const text = siteMapText(siteMap(manifest, check));
		const lines = text.split("\n");
		expect(lines).toContain(
			"└── /                             /                 reads: -                 tools: -                              access: anyone      declared, not sighted",
		);
		expect(lines).toContain(
			"    │   └── /items/:id            /items/:id        reads: -                 tools: -                              access: signed-in   sighted, not declared  resolved from urls.item(':id') in client/src/urls.ts",
		);
		expect(lines).toContain(
			"    └── /orders                   /orders           reads: -                 tools: -                              access: role:admin",
		);
		expect(lines).toContain(
			"    ├── /account                  /account          reads: Customer          tools: account.update                                     declared, not sighted",
		);
		expect(text).not.toContain("(read ");
		const before = read("expected.txt");
		const admin = (t: string) => t.slice(t.indexOf("client: admin/src"));
		expect(admin(text)).toBe(admin(before));
		for (const line of lines) expect(line).not.toMatch(/ $/);
	});
});
