import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
	checkEvals,
	checkFlows,
	checkManifestReferences,
	type Manifest,
	type ManifestError,
	serialiseManifest,
} from "./manifest.js";
import { isAccess } from "./vocabulary.js";

function readFixture(name: string): string {
	return readFileSync(
		new URL(`./fixtures/manifests/${name}`, import.meta.url),
		"utf8",
	);
}

function parsed(input: unknown): Manifest {
	const found = checkManifestReferences(input as Manifest);
	if (found.length > 0) {
		throw new Error(`expected no error, got: ${JSON.stringify(found)}`);
	}
	return input as Manifest;
}

function errors(input: unknown): ManifestError[] {
	const found = checkManifestReferences(input as Manifest);
	if (found.length === 0) throw new Error("expected errors, got none");
	return found;
}

function minimal(): Manifest {
	return JSON.parse(readFixture("minimal.json"));
}

function first<T>(xs: T[]): T {
	const x = xs[0];
	if (x === undefined) throw new Error("fixture element missing");
	return x;
}

function force(target: object, key: string, value: unknown): void {
	(target as Record<string, unknown>)[key] = value;
}

function declared(target: object, key: string, value: unknown): void {
	(target as Record<string, unknown>)[key] = value;
}

for (const fixture of ["minimal.json", "partial.json", "side-by-side.json"]) {
	describe(fixture, () => {
		const text = readFixture(fixture);

		test("holds no reference error", () => {
			expect(checkManifestReferences(JSON.parse(text))).toEqual([]);
		});
	});
}

test("the serialisation is canonical: keys sorted, two-space indent, trailing newline", () => {
	const s = serialiseManifest(parsed(minimal()));
	expect(s.startsWith('{\n  "clients": [')).toBe(true);
	expect(s.endsWith("}\n")).toBe(true);
	const reordered = Object.fromEntries(Object.entries(minimal()).reverse());
	expect(serialiseManifest(parsed(reordered))).toBe(s);
});

test("a page's name is unique within its client, so two clients may each declare home", () => {
	const m = minimal();
	const web = first(m.clients);
	const home = {
		kind: "page" as const,
		name: "home",
		client: web.name,
		reads: [] as string[],
		tools: [] as string[],
	};
	first(m.modules).pages = ["home"];
	web.pages = [home];
	m.clients.push({
		...web,
		name: "admin",
		path: "admin",
		pages: [{ ...home, client: "admin" }],
	});
	expect(checkManifestReferences(m)).toEqual([]);
	web.pages = [home, { ...home }];
	expect(errors(m)).toEqual([
		{
			path: "clients[0].pages[1].name",
			message: 'duplicate page name "home"',
		},
	]);
});

test("a dangling reference is an error naming the reference", () => {
	const m = minimal();
	first(m.modules).imports = ["Billing"];
	const found = errors(m);
	expect(found).toHaveLength(1);
	expect(found[0]?.path).toBe("modules[0].imports[0]");
	expect(found[0]?.message).toContain('"Billing"');
});

test("a surface's writes is read: optional, absent kept absent; each name an entity's or a table's of the stores, any other the one error a bad name is", () => {
	const m = minimal();
	const [list, add] = first(m.modules).surfaces;
	if (list === undefined || add === undefined) throw new Error("fixture");
	delete list.writes;
	add.writes = ["Book", "book_fact"];
	const read = parsed(m);
	expect("writes" in first(first(read.modules).surfaces)).toBe(false);
	expect(first(read.modules).surfaces[1]?.writes).toEqual([
		"Book",
		"book_fact",
	]);
	add.writes = ["Book", "Ghost"];
	expect(errors(m)).toEqual([
		{
			path: "modules[0].surfaces[1].writes[1]",
			message: '"Ghost" names no entity or table',
		},
	]);
});

test("a manifest with two errors returns both", () => {
	const m = minimal();
	first(m.modules).layer = "domain";
	first(first(m.clients).pages).reads = ["Author"];
	const found = errors(m);
	expect(found.map((e) => e.path).sort()).toEqual([
		"clients[0].pages[0].reads[0]",
		"modules[0].layer",
	]);
	expect(found.map((e) => e.message).join(" ")).toContain('"domain"');
	expect(found.map((e) => e.message).join(" ")).toContain('"Author"');
});

test("a nested value whose back-reference names another parent is an error", () => {
	const m = minimal();
	first(first(m.modules).entities).module = "Authors";
	const found = errors(m);
	expect(found).toHaveLength(1);
	expect(found[0]?.path).toBe("modules[0].entities[0].module");
	expect(found[0]?.message).toContain('"Authors"');
	expect(found[0]?.message).toContain('"Books"');
});

test("duplicate names within a noun are an error", () => {
	const m = minimal();
	const second = m.layers[1];
	if (second === undefined) throw new Error("fixture element missing");
	second.name = "modules";
	first(m.layers).mayImport = ["modules"];
	const found = errors(m);
	expect(found.map((e) => e.message)).toEqual([
		'duplicate layer name "modules"',
	]);
});

test("partial.json parses with its unmanaged entries intact, audit_log a table of its store", () => {
	const p = parsed(JSON.parse(readFixture("partial.json")));
	expect(p.unmanaged).toEqual({
		modules: [{ name: "Legacy", path: "src/modules/legacy" }],
		files: ["src/scripts/seed.ts", "src/util/time.ts"],
	});
	expect(first(p.stores).tables.map((t) => t.name)).toContain("audit_log");
	expect(p.modules.map((m) => m.name)).toEqual(["Books"]);
});

test("a declared module may import an unmanaged one", () => {
	const m: Manifest = JSON.parse(readFixture("partial.json"));
	first(m.modules).imports = ["Legacy"];
	expect(parsed(m).modules[0]?.imports).toEqual(["Legacy"]);
});

describe("version 2: the vocabulary gaps", () => {
	test("a client layer naming nothing is an error naming it", () => {
		const m = minimal();
		first(m.clients).layer = "frontend";
		expect(errors(m)).toEqual([
			{ path: "clients[0].layer", message: '"frontend" names no layer' },
		]);
	});

	test("a path with a .. segment is an error naming it", () => {
		const m = minimal();
		first(m.clients).path = "../client";
		const found = errors(m);
		expect(found).toHaveLength(1);
		expect(found[0]?.path).toBe("clients[0].path");
		expect(found[0]?.message).toContain('"../client"');
		expect(found[0]?.message).toContain('".."');
	});

	test("a path starting with / is an error naming it", () => {
		const m = minimal();
		m.unmanaged.files = ["/etc/seed.ts"];
		const found = errors(m);
		expect(found).toHaveLength(1);
		expect(found[0]?.path).toBe("unmanaged.files[0]");
		expect(found[0]?.message).toContain('"/etc/seed.ts"');
	});

	test("a module's and an entity's tables naming no table of the manifest parse: the checker compares them with the schema, table-not-found", () => {
		const m = minimal();
		first(m.modules).tables.push("audit_log");
		first(first(m.modules).entities).tables.push("audit_log");
		const p = parsed(m);
		expect(first(p.modules).tables).toContain("audit_log");
		expect(first(first(p.modules).entities).tables).toContain("audit_log");
	});

	test("side-by-side.json writes the five facts the branch test could not", () => {
		const p = parsed(JSON.parse(readFixture("side-by-side.json")));
		const orders = first(p.modules);
		expect(p.service.path).toBe("backend");
		expect(first(p.clients)).toMatchObject({ path: "client", layer: "client" });
		expect(first(orders.entities).tables).toEqual(["order_fact", "audit_log"]);
		expect(orders.surfaces.map((s) => s.name)).toEqual([
			"orders.place",
			"placeOrder",
		]);
		expect(first(p.stores).tables.map((t) => t.name)).toContain("audit_log");
		expect(first(first(p.stores).tables).relations[0]?.to).toBe("audit_log");
	});
});

describe("an unmanaged module's layer", () => {
	function withLayer(layer: unknown): Manifest {
		const m: Manifest = JSON.parse(readFixture("partial.json"));
		force(first(m.unmanaged.modules), "layer", layer);
		return m;
	}

	test("a declared layer parses, and the round trip is lossless and a fixed point", () => {
		const m = withLayer("providers");
		const p = parsed(m);
		expect(p.unmanaged.modules).toEqual([
			{ name: "Legacy", path: "src/modules/legacy", layer: "providers" },
		]);
		const s = serialiseManifest(p);
		expect(JSON.parse(s)).toEqual(JSON.parse(JSON.stringify(m)));
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
	});

	test("a layer naming no layer is exactly one error naming it", () => {
		expect(errors(withLayer("nope"))).toEqual([
			{ path: "unmanaged.modules[0].layer", message: '"nope" names no layer' },
		]);
	});

	test("with no layer, the key is absent when parsed and when written", () => {
		for (const name of ["partial.json", "side-by-side.json"]) {
			const p = parsed(JSON.parse(readFixture(name)));
			for (const u of p.unmanaged.modules) {
				expect(Object.keys(u)).toEqual(["name", "path"]);
			}
			const written = JSON.parse(serialiseManifest(p)) as {
				unmanaged: unknown;
			};
			expect(JSON.stringify(written.unmanaged)).not.toContain('"layer"');
		}
	});
});

describe("a table's exceptions", () => {
	const FILE = "src/modules/books/erase.ts";
	const REASON = "erasure of a person's facts on request";
	function withExceptions(exceptions: unknown, index = 0): Manifest {
		const m = minimal();
		const t = first(m.stores).tables[index];
		if (t === undefined) throw new Error("fixture table missing");
		force(t, "exceptions", exceptions);
		return m;
	}
	const one = (fields: Record<string, unknown> = {}) => ({
		op: "upsert",
		file: FILE,
		why: REASON,
		...fields,
	});

	test("an exception on a facts table parses, and the round trip is lossless and a fixed point", () => {
		const m = withExceptions([
			one(),
			one({ op: "cascade", file: "prisma/schema.prisma" }),
		]);
		const p = parsed(m);
		expect(first(first(p.stores).tables).exceptions).toEqual([
			{ op: "upsert", file: FILE, why: REASON },
			{ op: "cascade", file: "prisma/schema.prisma", why: REASON },
		]);
		const s = serialiseManifest(p);
		expect(JSON.parse(s)).toEqual(JSON.parse(JSON.stringify(m)));
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
	});

	test("with no exceptions, the key is absent when parsed and when written", () => {
		for (const name of ["minimal.json", "partial.json", "side-by-side.json"]) {
			const p = parsed(JSON.parse(readFixture(name)));
			for (const t of p.stores.flatMap((s) => s.tables)) {
				expect(Object.keys(t)).not.toContain("exceptions");
			}
			expect(serialiseManifest(p)).not.toContain('"exceptions"');
		}
	});

	test("an exception on a derived table parses, a create among its ops (an exception excuses a write outside the table's owner, on a table of any kind)", () => {
		const p = parsed(withExceptions([one(), one({ op: "create" })], 1));
		expect(first(p.stores).tables[1]?.exceptions).toEqual([
			{ op: "upsert", file: FILE, why: REASON },
			{ op: "create", file: FILE, why: REASON },
		]);
	});

	test("two exceptions with the same op and file are one error at the second, naming the duplicate", () => {
		expect(errors(withExceptions([one(), one({ why: "again" })]))).toEqual([
			{
				path: "stores[0].tables[0].exceptions[1]",
				message: `table "book_fact" declares a second exception for upsert in ${FILE}`,
			},
		]);
	});

	test("the same file with another op, or the same op at another file, is no duplicate", () => {
		const p = parsed(
			withExceptions([one(), one({ op: "delete" }), one({ file: "src/x.ts" })]),
		);
		expect(first(first(p.stores).tables).exceptions).toHaveLength(3);
	});

	test("an exception's file is under the path rule", () => {
		expect(errors(withExceptions([one({ file: "/abs/erase.ts" })]))).toEqual([
			{
				path: "stores[0].tables[0].exceptions[0].file",
				message:
					'path "/abs/erase.ts" starts with "/"; paths are relative to the repository root',
			},
		]);
		expect(errors(withExceptions([one({ file: "../erase.ts" })]))).toEqual([
			{
				path: "stores[0].tables[0].exceptions[0].file",
				message:
					'path "../erase.ts" has a ".." segment; paths are relative to the repository root',
			},
		]);
	});

	test("a path holding a backslash is refused on every path field, so a path written ..\\x cannot climb out", () => {
		expect(errors(withExceptions([one({ file: "..\\erase.ts" })]))).toEqual([
			{
				path: "stores[0].tables[0].exceptions[0].file",
				message:
					'path "..\\erase.ts" holds a "\\"; paths are written with "/" and are relative to the repository root',
			},
		]);
	});
});

describe("access on a surface and a page", () => {
	test("isAccess: anyone, signed-in, role: and at least one character; nothing else", () => {
		for (const ok of ["anyone", "signed-in", "role:admin", "role:a"]) {
			expect(isAccess(ok), ok).toBe(true);
		}
		for (const bad of [
			"role:",
			"Anyone",
			"signed in",
			"admin",
			"",
			undefined,
			null,
			3,
			["anyone"],
		]) {
			expect(isAccess(bad), String(bad)).toBe(false);
		}
	});

	test("written, it is read and written back; absent, the key is absent when parsed and when written", () => {
		const m = minimal();
		declared(first(first(m.modules).surfaces), "access", "signed-in");
		declared(first(first(m.clients).pages), "access", "role:admin");
		const p = parsed(JSON.parse(JSON.stringify(m)));
		expect(first(first(p.modules).surfaces).access).toBe("signed-in");
		expect(first(first(p.clients).pages).access).toBe("role:admin");
		expect(parsed(JSON.parse(serialiseManifest(p)))).toStrictEqual(p);
		const plain = parsed(minimal());
		for (const s of plain.modules.flatMap((x) => x.surfaces)) {
			expect(Object.keys(s)).not.toContain("access");
		}
		for (const page of plain.clients.flatMap((x) => x.pages)) {
			expect(Object.keys(page)).not.toContain("access");
		}
		expect(serialiseManifest(plain)).not.toContain('"access"');
	});
});

describe("read models", () => {
	type Raw = Record<string, unknown>;

	function withReadModels(): Raw {
		const m = minimal() as unknown as {
			stores: { tables: Raw[] }[];
			modules: Raw[];
			clients: { pages: Raw[] }[];
			unmanaged: Raw;
		};
		const store = first(m.stores);
		store.tables.push(
			{
				kind: "table",
				name: "book_shelf",
				store: "main",
				derived: true,
				relations: [],
			},
			{
				kind: "table",
				name: "visit",
				store: "main",
				derived: false,
				stateful: true,
				relations: [],
			},
		);
		const mod = first(m.modules) as Raw & { surfaces: Raw[] };
		mod.tables = ["book_fact", "book_view", "book_shelf", "visit"];
		mod.readModels = [
			{
				kind: "readmodel",
				name: "Shelves",
				module: "Books",
				from: ["Book"],
				kept: ["inline"],
				tables: ["book_view"],
				rebuild: "src/modules/books/rebuild.ts",
			},
			{
				kind: "readmodel",
				name: "Totals",
				module: "Books",
				from: ["Shelves"],
				kept: ["after", "snapshot"],
				tables: ["book_shelf"],
				after: "Shelves",
				also: "a refresh from the catalogue",
				grants: "role:reader",
			},
			{
				kind: "readmodel",
				name: "Search",
				module: "Books",
				from: ["Book"],
				kept: ["on-read"],
				tables: [],
			},
		];
		first(mod.surfaces).reads = ["Shelves"];
		first(first(m.clients).pages).reads = ["Book", "Search"];
		return m as unknown as Raw;
	}

	const rm = (m: Raw, i: number): Raw =>
		((first(m.modules as Raw[]) as Raw).readModels as Raw[])[i] as Raw;
	const visit = (m: Raw): Raw =>
		(first(m.stores as { tables: Raw[] }[]).tables[3] as Raw) ?? {};

	test("parses, and its serialisation is a fixed point; the version is the current one, 3", () => {
		const p = parsed(withReadModels());
		expect(p.version).toBe(3);
		expect(first(p.modules).readModels?.map((r) => r.name)).toEqual([
			"Shelves",
			"Totals",
			"Search",
		]);
		const s = serialiseManifest(p);
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
		expect(JSON.parse(s)).toEqual(withReadModels());
	});

	test("a surface's reads, read from its handler, may be [] and may name an entity, a read model or a table of the stores; each kept as written through a round trip", () => {
		const m = withReadModels();
		const surfaces = first(m.modules as Raw[]).surfaces as Raw[];
		(surfaces[0] as Raw).reads = [];
		const empty = parsed(m);
		expect(first(first(empty.modules).surfaces).reads).toEqual([]);
		expect(
			serialiseManifest(parsed(JSON.parse(serialiseManifest(empty)))),
		).toBe(serialiseManifest(empty));
		(surfaces[0] as Raw).reads = ["Book", "Shelves", "visit"];
		expect(first(first(parsed(m).modules).surfaces).reads).toEqual([
			"Book",
			"Shelves",
			"visit",
		]);
	});

	test("a module with no read model writes no readModels key; a table not stateful no stateful key", () => {
		const s = serialiseManifest(parsed(minimal()));
		expect(s.includes("readModels")).toBe(false);
		expect(s.includes("stateful")).toBe(false);
	});

	const cases: [string, (m: Raw) => void, ManifestError[]][] = [
		[
			"stateful beside derived: true",
			(m) => {
				visit(m).derived = true;
			},
			[
				{
					path: "stores[0].tables[3].stateful",
					message:
						'table "visit" is declared derived and stateful; a stateful table is never derived',
				},
			],
		],
		[
			"a surface's reads naming nothing",
			(m) => {
				((first(m.modules as Raw[]).surfaces as Raw[])[0] as Raw).reads = [
					"Ghost",
				];
			},
			[
				{
					path: "modules[0].surfaces[0].reads[0]",
					message: '"Ghost" names no entity, read model or table',
				},
			],
		],
		[
			"a page's reads naming a table",
			(m) => {
				first(first(m.clients as { pages: Raw[] }[]).pages).reads = ["visit"];
			},
			[
				{
					path: "clients[0].pages[0].reads[0]",
					message: '"visit" names no entity or read model',
				},
			],
		],
		[
			"a page's reads naming nothing",
			(m) => {
				first(first(m.clients as { pages: Raw[] }[]).pages).reads = [
					"Book",
					"Ghost",
				];
			},
			[
				{
					path: "clients[0].pages[0].reads[1]",
					message: '"Ghost" names no entity or read model',
				},
			],
		],
		[
			"a page's calls not sorted, each once",
			(m) => {
				first(first(m.clients as { pages: Raw[] }[]).pages).calls = [
					"book.get",
					"book.follow",
				];
			},
			[
				{
					path: "clients[0].pages[0].calls",
					message: "calls are not sorted, each once",
				},
			],
		],
		[
			"two read models of one name",
			(m) => {
				rm(m, 2).name = "Totals";
				first(first(m.clients as { pages: Raw[] }[]).pages).reads = ["Book"];
			},
			[
				{
					path: "modules[0].readModels[2].name",
					message: 'duplicate read model name "Totals"',
				},
			],
		],
		[
			"a read model with an entity's name",
			(m) => {
				rm(m, 1).name = "Book";
			},
			[
				{
					path: "modules[0].readModels[1].name",
					message:
						'read model "Book" has an entity\'s name; a name in from and reads resolves one way',
				},
			],
		],
		[
			"a read model's module not the enclosing one",
			(m) => {
				rm(m, 0).module = "Other";
			},
			[
				{
					path: "modules[0].readModels[0].module",
					message: 'module "Other" does not match the enclosing module "Books"',
				},
			],
		],
		[
			"from empty",
			(m) => {
				rm(m, 0).from = [];
			},
			[
				{
					path: "modules[0].readModels[0].from",
					message:
						'read model "Shelves" derives from nothing; name an entity or a read model',
				},
			],
		],
		[
			"from itself",
			(m) => {
				rm(m, 0).from = ["Shelves"];
			},
			[
				{
					path: "modules[0].readModels[0].from[0]",
					message: 'read model "Shelves" derives from itself',
				},
			],
		],
		[
			"from naming nothing",
			(m) => {
				rm(m, 0).from = ["Ghost"];
			},
			[
				{
					path: "modules[0].readModels[0].from[0]",
					message: '"Ghost" names no entity or read model',
				},
			],
		],
		[
			"kept empty",
			(m) => {
				rm(m, 0).kept = [];
			},
			[
				{
					path: "modules[0].readModels[0].kept",
					message:
						'read model "Shelves" is kept no way; name one or more of "inline", "after", "on-read", "snapshot"',
				},
			],
		],
		[
			"kept naming no way",
			(m) => {
				rm(m, 0).kept = ["live"];
			},
			[
				{
					path: "modules[0].readModels[0].kept[0]",
					message:
						'expected one of "inline", "after", "on-read", "snapshot", got "live"',
				},
			],
		],
		[
			"a way twice",
			(m) => {
				rm(m, 0).kept = ["inline", "inline"];
			},
			[
				{
					path: "modules[0].readModels[0].kept[1]",
					message: 'read model "Shelves" lists the way "inline" twice',
				},
			],
		],
		[
			"on-read beside another way",
			(m) => {
				rm(m, 2).kept = ["on-read", "after"];
			},
			[
				{
					path: "modules[0].readModels[2].kept",
					message:
						'read model "Search" is kept "on-read" beside another way; "on-read" stands alone',
				},
			],
		],
		[
			"an on-read model with tables",
			(m) => {
				rm(m, 2).tables = ["book_view"];
			},
			[
				{
					path: "modules[0].readModels[2].tables",
					message:
						'read model "Search" is kept "on-read", which stores nothing; it lists no tables',
				},
			],
		],
		[
			"a stored model with no tables",
			(m) => {
				rm(m, 0).tables = [];
			},
			[
				{
					path: "modules[0].readModels[0].tables",
					message:
						'read model "Shelves" lists no tables; only an "on-read" model stores nothing',
				},
			],
		],
		[
			"a facts table",
			(m) => {
				rm(m, 0).tables = ["book_fact"];
			},
			[
				{
					path: "modules[0].readModels[0].tables[0]",
					message:
						'read model "Shelves" lists "book_fact", which is declared facts; a read model keeps derived tables only',
				},
			],
		],
		[
			"a stateful table",
			(m) => {
				rm(m, 0).tables = ["visit"];
			},
			[
				{
					path: "modules[0].readModels[0].tables[0]",
					message:
						'read model "Shelves" lists "visit", which is declared stateful; a read model keeps derived tables only',
				},
			],
		],
		[
			"a table its module does not keep",
			(m) => {
				first(m.modules as Raw[]).tables = ["book_fact", "visit"];
				(first(m.modules as Raw[]).entities as Raw[])[0] = {
					...((first(m.modules as Raw[]).entities as Raw[])[0] as Raw),
					tables: ["book_fact"],
				};
			},
			[
				{
					path: "modules[0].readModels[0].tables[0]",
					message:
						'read model "Shelves" lists "book_view", which module "Books" does not keep',
				},
				{
					path: "modules[0].readModels[1].tables[0]",
					message:
						'read model "Totals" lists "book_shelf", which module "Books" does not keep',
				},
			],
		],
		[
			"a table its module's entity names but its module's tables do not (a read model's tables are its own module's)",
			(m) => {
				first(m.modules as Raw[]).tables = ["book_fact", "book_shelf"];
				(first(m.modules as Raw[]).entities as Raw[])[0] = {
					...((first(m.modules as Raw[]).entities as Raw[])[0] as Raw),
					tables: ["book_fact", "book_view"],
				};
			},
			[
				{
					path: "modules[0].readModels[0].tables[0]",
					message:
						'read model "Shelves" lists "book_view", which module "Books" does not keep',
				},
			],
		],
		[
			"a rebuild off the path rule",
			(m) => {
				rm(m, 0).rebuild = "../elsewhere/rebuild.ts";
			},
			[
				{
					path: "modules[0].readModels[0].rebuild",
					message:
						'path "../elsewhere/rebuild.ts" has a ".." segment; paths are relative to the repository root',
				},
			],
		],
		[
			"a rebuild on an on-read model",
			(m) => {
				rm(m, 2).rebuild = "src/modules/books/search.ts";
			},
			[
				{
					path: "modules[0].readModels[2].rebuild",
					message:
						'read model "Search" is kept "on-read"; it has nothing to rebuild',
				},
			],
		],
		[
			"also empty",
			(m) => {
				rm(m, 1).also = "";
			},
			[
				{
					path: "modules[0].readModels[1].also",
					message:
						'read model "Totals": also is empty; state the input or omit the key',
				},
			],
		],
		[
			"after itself",
			(m) => {
				rm(m, 1).after = "Totals";
			},
			[
				{
					path: "modules[0].readModels[1].after",
					message: 'read model "Totals" runs after itself',
				},
			],
		],
		[
			"after naming nothing",
			(m) => {
				rm(m, 1).after = "Ghost";
			},
			[
				{
					path: "modules[0].readModels[1].after",
					message: '"Ghost" names no read model',
				},
			],
		],
		[
			"after in a cycle",
			(m) => {
				rm(m, 0).after = "Totals";
			},
			[
				{
					path: "modules[0].readModels[0].after",
					message:
						'read model "Shelves" runs after itself through "after": Shelves -> Totals -> Shelves',
				},
				{
					path: "modules[0].readModels[1].after",
					message:
						'read model "Totals" runs after itself through "after": Totals -> Shelves -> Totals',
				},
			],
		],
		[
			"grants not an access",
			(m) => {
				rm(m, 1).grants = "admins";
			},
			[
				{
					path: "modules[0].readModels[1].grants",
					message:
						'expected "anyone", "signed-in" or "role:<name>", got "admins"',
				},
			],
		],
	];
	for (const [name, breakIt, expected] of cases) {
		test(`refused: ${name}`, () => {
			const m = withReadModels();
			breakIt(m);
			expect(errors(m)).toEqual(expected);
		});
	}

	test("an exception on a stateful table parses", () => {
		const m = withReadModels();
		const exceptions = [
			{ op: "update", file: "src/modules/books/visit.ts", why: "a count" },
		];
		visit(m).exceptions = exceptions;
		expect(first(parsed(m).stores).tables[3]?.exceptions).toEqual(exceptions);
	});

	test("a table in two read models is refused", () => {
		const m = withReadModels();
		rm(m, 1).tables = ["book_view"];
		expect(errors(m)).toEqual([
			{
				path: "modules[0].readModels[1].tables[0]",
				message:
					'table "book_view" is kept by read model "Shelves" too; a table is in one read model',
			},
		]);
	});
});

describe("flows", () => {
	type Raw = Record<string, unknown>;

	function withFlows(): Raw {
		const m = minimal() as unknown as { modules: Raw[] };
		first(m.modules).flows = [
			{ kind: "flow", name: "Books.shelve", module: "Books" },
			{ kind: "flow", name: "Books.weed", module: "Books" },
		];
		return m as unknown as Raw;
	}

	const flow = (m: Raw, i: number): Raw =>
		((first(m.modules as Raw[]) as Raw).flows as Raw[])[i] as Raw;

	test("parses, and its serialisation is a fixed point; the version is the current one, 3", () => {
		const p = parsed(withFlows());
		expect(p.version).toBe(3);
		expect(first(p.modules).flows).toEqual([
			{ kind: "flow", name: "Books.shelve", module: "Books" },
			{ kind: "flow", name: "Books.weed", module: "Books" },
		]);
		const s = serialiseManifest(p);
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
		expect(JSON.parse(s)).toEqual(withFlows());
	});

	test("a module with no flow writes no flows key", () => {
		const p = parsed(minimal());
		expect("flows" in first(p.modules)).toBe(false);
		expect(serialiseManifest(p).includes('"flows"')).toBe(false);
	});

	test("a migration's way is one of the three", () => {
		const manifest = parsed(withFlows());
		const flow = manifest.modules.flatMap((m) => m.flows ?? [])[0];
		if (flow === undefined) throw new Error("no flow");
		flow.migrations = { "1": "no-transform", "2": "transform", "3": "unread" };
		expect(checkFlows(manifest)).toEqual([]);
		flow.migrations = { "1": "moved" as "transform" };
		expect(checkFlows(manifest).map((e) => e.message)).toEqual([
			'expected "no-transform", "transform" or "unread", got "moved"',
		]);
	});

	test("a flow's input is each field's schema, or one schema, as text", () => {
		const manifest = parsed(withFlows());
		const flow = manifest.modules.flatMap((m) => m.flows ?? [])[0];
		if (flow === undefined) throw new Error("no flow");
		for (const input of [{}, { id: "Schema.String" }, "Schema.Null"]) {
			flow.input = input;
			expect(checkFlows(manifest)).toEqual([]);
		}
		for (const input of [{ id: "" }, { id: 1 }, "", null]) {
			flow.input = input as unknown as string;
			expect(checkFlows(manifest)).toHaveLength(1);
		}
	});

	test("checkFlows, shared with the extractor, finds nothing on a valid manifest", () => {
		expect(checkFlows(parsed(withFlows()))).toEqual([]);
	});

	const cases: [string, (m: Raw) => void, ManifestError[]][] = [
		[
			"a flow's empty name",
			(m) => {
				flow(m, 0).name = "";
			},
			[
				{
					path: "modules[0].flows[0].name",
					message: "a flow's name is empty",
				},
			],
		],
		[
			"two flows of one name",
			(m) => {
				flow(m, 1).name = "Books.shelve";
			},
			[
				{
					path: "modules[0].flows[1].name",
					message: 'duplicate flow name "Books.shelve"',
				},
			],
		],
		[
			"two flows of one name in two modules",
			(m) => {
				const other = JSON.parse(
					JSON.stringify(first(m.modules as Raw[])),
				) as Raw;
				other.name = "Shelf";
				other.path = "src/modules/shelf";
				other.entities = [];
				other.surfaces = [];
				other.tables = [];
				other.pages = [];
				other.imports = [];
				other.flows = [{ kind: "flow", name: "Books.weed", module: "Shelf" }];
				(m.modules as Raw[]).push(other);
			},
			[
				{
					path: "modules[1].flows[0].name",
					message: 'duplicate flow name "Books.weed"',
				},
			],
		],
		[
			"a flow's module other than the enclosing one",
			(m) => {
				flow(m, 1).module = "Shelf";
			},
			[
				{
					path: "modules[0].flows[1].module",
					message: 'module "Shelf" does not match the enclosing module "Books"',
				},
			],
		],
		[
			"a wait's answer neither starter nor an access",
			(m) => {
				declared(flow(m, 0), "waits", { approval: { answer: "owner" } });
			},
			[
				{
					path: "modules[0].flows[0].waits.approval.answer",
					message:
						'expected "starter", "flow" or an access ("anyone", "signed-in", "role:<name>"), got "owner"',
				},
			],
		],
		[
			"a request wait notifying none, and one notifying 50 alone accepted",
			(m) => {
				declared(flow(m, 0), "waits", {
					request: { answer: "flow", notifies: 0 },
					reply: { answer: "flow", notifies: 50 },
				});
			},
			[
				{
					path: "modules[0].flows[0].waits.request.notifies",
					message: "expected a whole number above 0, got 0",
				},
			],
		],
		[
			"an empty version, and a step continuing as another flow than its own",
			(m) => {
				declared(flow(m, 0), "version", "");
				declared(flow(m, 1), "steps", [
					{
						kind: "step",
						name: "close",
						steps: [
							{
								kind: "continue",
								flow: "Books.shelve",
								text: "continueAs(input)",
							},
						],
					},
				]);
			},
			[
				{
					path: "modules[0].flows[0].version",
					message: 'expected a non-empty string, got ""',
				},
				{
					path: "modules[0].flows[1].steps[0].steps[0].flow",
					message:
						'a flow continues as itself, "Books.weed", got "Books.shelve"',
				},
			],
		],
	];
	for (const [name, breakIt, expected] of cases) {
		test(`refused: ${name}`, () => {
			const m = withFlows();
			breakIt(m);
			expect(errors(m)).toEqual(expected);
		});
	}
});

describe("a page's streams", () => {
	test("written, they are read and written back; absent, the key is absent when parsed and when written, at version 2", () => {
		const m = minimal();
		force(first(first(m.clients).pages), "streams", ["Books.lend"]);
		const p = parsed(JSON.parse(JSON.stringify(m)));
		expect(p.version).toBe(3);
		expect(first(first(p.clients).pages).streams).toEqual(["Books.lend"]);
		expect(parsed(JSON.parse(serialiseManifest(p)))).toStrictEqual(p);
		const plain = parsed(minimal());
		for (const page of plain.clients.flatMap((x) => x.pages)) {
			expect(Object.keys(page)).not.toContain("streams");
		}
		expect(serialiseManifest(plain)).not.toContain('"streams"');
	});
});

describe("a client's form", () => {
	test("written, it is read and written back", () => {
		const m = minimal();
		force(first(m.clients), "form", "ssr");
		const p = parsed(JSON.parse(JSON.stringify(m)));
		expect(first(p.clients).form).toBe("ssr");
		expect(parsed(JSON.parse(serialiseManifest(p)))).toStrictEqual(p);
	});
});

describe("evals", () => {
	type Raw = Record<string, unknown>;

	function withEvals(): Raw {
		const m = minimal() as unknown as { modules: Raw[] };
		first(m.modules).flows = [
			{ kind: "flow", name: "Books.shelve", module: "Books" },
		];
		first(m.modules).evals = [
			{
				kind: "eval",
				name: "shelve",
				module: "Books",
				flow: "Books.shelve",
				points: [
					{ name: "after-start" },
					{ name: "until-pause", after: "triage", until: "pause" },
				],
				changes: ["none", "pause-2ms"],
				pass: { differing: 0, score: 0.5 },
			},
			{
				kind: "eval",
				name: "weed",
				module: "Books",
				flow: "Books.shelve",
				points: [{ name: "after-start" }],
				changes: ["none"],
			},
		];
		return m as unknown as Raw;
	}

	const anEval = (m: Raw, i: number): Raw =>
		((first(m.modules as Raw[]) as Raw).evals as Raw[])[i] as Raw;

	test("parses, and its serialisation is a fixed point; the version is the current one, 3; no pass, no pass key", () => {
		const p = parsed(withEvals());
		expect(p.version).toBe(3);
		expect(first(p.modules).evals?.map((e) => e.name)).toEqual([
			"shelve",
			"weed",
		]);
		expect("pass" in (first(p.modules).evals?.[1] ?? {})).toBe(false);
		const s = serialiseManifest(p);
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
		expect(JSON.parse(s)).toEqual(withEvals());
	});

	test("a module with no eval writes no evals key", () => {
		const p = parsed(minimal());
		expect("evals" in first(p.modules)).toBe(false);
		expect(serialiseManifest(p).includes('"evals"')).toBe(false);
	});

	test("checkEvals, shared with the extractor, finds nothing on a valid manifest", () => {
		expect(checkEvals(parsed(withEvals()))).toEqual([]);
	});

	test("a module's imports, an entity's facts and an eval's points and changes absent: parses at version 3, each key absent, and the round trip is a fixed point", () => {
		const m = withEvals();
		const books = first(m.modules as Raw[]);
		delete books.imports;
		books.entities = [
			{
				kind: "entity",
				name: "Book",
				module: "Books",
				history: true,
				tables: [],
			},
		];
		for (const e of books.evals as Raw[]) {
			delete e.points;
			delete e.changes;
		}
		const p = parsed(m);
		expect(p.version).toBe(3);
		const module = first(p.modules);
		expect("imports" in module).toBe(false);
		expect("facts" in (module.entities[0] ?? {})).toBe(false);
		for (const e of module.evals ?? []) {
			expect("points" in e).toBe(false);
			expect("changes" in e).toBe(false);
		}
		const s = serialiseManifest(p);
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
		expect(JSON.parse(s)).toEqual(m);
	});

	test("checkEvals checks a side only when present: no points, no changes and so no none rule; a present side still checked", () => {
		const m = parsed(withEvals());
		const evals = first(m.modules).evals ?? [];
		const [shelve, weed] = evals;
		if (shelve === undefined || weed === undefined) throw new Error("fixture");
		const { points: _, changes: __, ...bare } = shelve;
		first(m.modules).evals = [bare, { ...weed, changes: ["fast"] }];
		expect(checkEvals(m)).toEqual([
			{
				path: "modules[0].evals[1].changes",
				message: 'eval "weed" lists no change "none", the flow as recorded',
			},
		]);
	});

	const cases: [string, (m: Raw) => void, ManifestError[]][] = [
		[
			"a duplicate eval name, an empty flow, a module not the enclosing one",
			(m) => {
				anEval(m, 1).name = "shelve";
				anEval(m, 1).flow = "";
				anEval(m, 1).module = "Shelves";
			},
			[
				{
					path: "modules[0].evals[1].name",
					message: 'duplicate eval name "shelve"',
				},
				{
					path: "modules[0].evals[1].module",
					message:
						'module "Shelves" does not match the enclosing module "Books"',
				},
				{
					path: "modules[0].evals[1].flow",
					message: "an eval's flow is empty",
				},
			],
		],
		[
			"changes without none, a change twice, a point twice",
			(m) => {
				anEval(m, 0).changes = ["pause-2ms", "pause-2ms"];
				anEval(m, 0).points = [{ name: "a" }, { name: "a" }];
			},
			[
				{
					path: "modules[0].evals[0].points[1].name",
					message: 'duplicate point name "a"',
				},
				{
					path: "modules[0].evals[0].changes[1]",
					message: 'duplicate change name "pause-2ms"',
				},
				{
					path: "modules[0].evals[0].changes",
					message: 'eval "shelve" lists no change "none", the flow as recorded',
				},
			],
		],
		[
			"an empty pass, then a negative one",
			(m) => {
				anEval(m, 0).pass = {};
				anEval(m, 1).pass = { differing: -1 };
			},
			[
				{
					path: "modules[0].evals[0].pass",
					message: 'eval "shelve" declares an empty pass; omit the key instead',
				},
				{
					path: "modules[0].evals[1].pass.differing",
					message: "expected a finite number, at least 0, got -1",
				},
			],
		],
	];
	for (const [name, change, expected] of cases) {
		test(`rejected: ${name}`, () => {
			const m = withEvals();
			change(m);
			expect(errors(m)).toEqual(expected);
		});
	}
});

describe("entry points", () => {
	const holding = (entryPoints: unknown): Record<string, unknown> => ({
		...minimal(),
		entryPoints,
	});
	const point = (name: string, more: Record<string, unknown> = {}) => ({
		kind: "entrypoint",
		name,
		file: "packages/lib/src/index.ts",
		values: ["flow"],
		types: ["Fact"],
		...more,
	});

	test("a manifest holding entryPoints parses, version 3, and round-trips byte-equal, the key between clients and layers", () => {
		const text = serialiseManifest(
			holding([
				point("@x/lib"),
				point("@x/lib/sub", {
					file: "packages/lib/styles.css",
					values: [],
					types: [],
				}),
			]) as unknown as Manifest,
		);
		const p = parsed(JSON.parse(text));
		expect(p.version).toBe(3);
		expect(p.entryPoints?.map((e) => e.name)).toEqual(["@x/lib", "@x/lib/sub"]);
		expect(serialiseManifest(p)).toBe(text);
		const keys = Object.keys(JSON.parse(text));
		expect(keys.indexOf("entryPoints")).toBe(keys.indexOf("clients") + 1);
		expect(keys.indexOf("layers")).toBe(keys.indexOf("entryPoints") + 1);
		expect("entryPoints" in parsed(minimal())).toBe(false);
	});

	test("a name given twice is a duplicate entry point name at the second's name; a file off the path rule is the rule's message at its file", () => {
		expect(errors(holding([point("@x/lib"), point("@x/lib")]))).toEqual([
			{
				path: "entryPoints[1].name",
				message: 'duplicate entry point name "@x/lib"',
			},
		]);
		expect(
			errors(holding([point("@x/lib", { file: "../lib/src/index.ts" })])),
		).toEqual([
			{
				path: "entryPoints[0].file",
				message:
					'path "../lib/src/index.ts" has a ".." segment; paths are relative to the repository root',
			},
		]);
	});

	test("a name listed twice in values, or in types, is refused at its place, naming the entry point and the name", () => {
		expect(
			errors(
				holding([
					point("@x/lib", { values: ["a", "b", "a"], types: ["T", "T"] }),
				]),
			),
		).toEqual([
			{
				path: "entryPoints[0].values[2]",
				message: 'entry point "@x/lib" lists "a" twice in values',
			},
			{
				path: "entryPoints[0].types[1]",
				message: 'entry point "@x/lib" lists "T" twice in types',
			},
		]);
	});
});

describe("commands", () => {
	type Raw = Record<string, unknown>;

	function withCommands(): Raw {
		const m = minimal() as unknown as { modules: Raw[] };
		first(m.modules).commands = [
			{
				kind: "command",
				name: "rebuild",
				module: "Books",
				needs: ["DATABASE_URL"],
			},
			{
				kind: "command",
				name: "serve",
				module: "Books",
				needs: ["PORT"],
				offers: "Books.list",
			},
			{ kind: "command", name: "add.read-model", module: "Books" },
		];
		return m as unknown as Raw;
	}

	const commandOf = (m: Raw): Raw =>
		((first(m.modules as Raw[]) as Raw).commands as Raw[])[0] as Raw;

	test("parses, and its serialisation is a fixed point; the version stays 3; needs a list or absent; offers a service or absent; a module with none writes no commands key", () => {
		const p = parsed(withCommands());
		expect(p.version).toBe(3);
		expect(
			first(p.modules).commands?.map((c) => [c.name, c.needs, c.offers]),
		).toEqual([
			["rebuild", ["DATABASE_URL"], undefined],
			["serve", ["PORT"], "Books.list"],
			["add.read-model", undefined, undefined],
		]);
		const s = serialiseManifest(p);
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
		expect(JSON.parse(s)).toEqual(withCommands());
		const bare = serialiseManifest(parsed(minimal()));
		expect(bare.includes('"commands"')).toBe(false);
	});

	test.each([
		[
			"a command name twice in its module",
			(m: Raw) => {
				commandOf(m).name = "serve";
			},
			{
				path: "modules[0].commands[1].name",
				message: 'duplicate command name "serve"',
			},
		],
	])("rejected: %s", (_what, change, expected) => {
		const m = withCommands();
		change(m);
		expect(errors(m)).toEqual([expected]);
	});
});

describe("gateways", () => {
	const withGateways = (
		config: string[],
		second: Record<string, unknown> = {},
	): Manifest => {
		const m = minimal();
		m.config = [{ name: "KEY", secret: true, readBy: ["Books"] }];
		first(m.modules).gateways = [
			{
				kind: "gateway",
				name: "rates",
				module: "Books",
				file: "src/modules/books/rates.ts",
				sends: true,
				config,
			},
			{
				kind: "gateway",
				name: "embed",
				module: "Books",
				file: "src/modules/books/embed.ts",
				...second,
			},
		];
		return m;
	};

	test("a gateway with sends and config parses; a name twice in its module, another module, a path off the rule, and a config value the manifest lists not or twice are each refused at its place", () => {
		expect(parsed(withGateways(["KEY"])).version).toBe(3);
		expect(
			errors(
				withGateways(["KEY", "OTHER", "KEY"], {
					name: "rates",
					module: "Shelf",
					file: "../embed.ts",
				}),
			).map((e) => e.path),
		).toEqual([
			"modules[0].gateways[0].config[1]",
			"modules[0].gateways[0].config[2]",
			"modules[0].gateways[1].name",
			"modules[0].gateways[1].module",
			"modules[0].gateways[1].file",
		]);
	});
});

describe("ports", () => {
	type Raw = Record<string, unknown>;

	function withPorts(): Raw {
		const m = minimal() as unknown as { modules: Raw[] };
		first(m.modules).ports = [
			{
				kind: "port",
				name: "Payments",
				module: "Books",
				contract: "paymentsPort.contract",
				file: "src/modules/books/payments.ts",
				members: ["charge"],
				adapters: [
					{
						name: "cardPayments",
						module: "Books",
						file: "src/modules/books/payments.ts",
						runs: [],
						rates: [{ model: "m-1", price: "1 in · 2 out" }],
					},
					{
						name: "fakePayments",
						module: "Books",
						file: "src/modules/books/payments.ts",
						runs: [
							"src/modules/books/a.test.ts",
							"src/modules/books/payments.test.ts",
						],
						rates: "in code",
					},
				],
			},
			{
				kind: "port",
				name: "Mailer",
				module: "Books",
				contract: "mailerPort.contract",
				file: "src/modules/books/mailer.ts",
				members: [],
				adapters: [],
			},
		];
		return m as unknown as Raw;
	}

	const portOf = (m: Raw): Raw =>
		((first(m.modules as Raw[]) as Raw).ports as Raw[])[0] as Raw;

	test("parses, and its serialisation is a fixed point; the version stays 3; adapters [] for none; a module with none writes no ports key", () => {
		const p = parsed(withPorts());
		expect(p.version).toBe(3);
		expect(
			first(p.modules).ports?.map((x) => [x.name, x.adapters.length]),
		).toEqual([
			["Payments", 2],
			["Mailer", 0],
		]);
		const s = serialiseManifest(p);
		expect(serialiseManifest(parsed(JSON.parse(s)))).toBe(s);
		expect(JSON.parse(s)).toEqual(withPorts());
		const none = withPorts();
		portOf(none).adapters = [];
		expect(first(parsed(none).modules).ports?.[0]?.adapters).toEqual([]);
		const bare = serialiseManifest(parsed(minimal()));
		expect(bare.includes('"ports"')).toBe(false);
	});

	test.each([
		[
			"a port's name that is no identifier",
			(m: Raw) => {
				portOf(m).name = "Pay ments";
			},
			[
				{
					path: "modules[0].ports[0].name",
					message: 'port name "Pay ments" is not an identifier',
				},
			],
		],
		[
			"a contract that is no port's contract",
			(m: Raw) => {
				portOf(m).contract = "paymentsContract";
			},
			[
				{
					path: "modules[0].ports[0].contract",
					message: 'contract "paymentsContract" is not <variable>.contract',
				},
			],
		],
		[
			"one port name twice in the manifest",
			(m: Raw) => {
				portOf(m).name = "Mailer";
			},
			[
				{
					path: "modules[0].ports[1].name",
					message: 'duplicate port name "Mailer"',
				},
			],
		],
		[
			"a port whose module is not the enclosing one",
			(m: Raw) => {
				portOf(m).module = "Shelf";
			},
			[
				{
					path: "modules[0].ports[0].module",
					message: 'module "Shelf" does not match the enclosing module "Books"',
				},
			],
		],
		[
			"the read fields off their rules: a path off the path rule, an adapter of no module, one model priced twice, runs unsorted and twice",
			(m: Raw) => {
				const port = portOf(m);
				port.file = "/src/modules/books/payments.ts";
				const [card, fake] = port.adapters as Raw[];
				(card as Raw).module = "Shelf";
				(card as Raw).rates = [
					{ model: "m-1", price: "1 in" },
					{ model: "m-1", price: "2 in" },
				];
				(fake as Raw).runs = [
					"src/modules/books/payments.test.ts",
					"src/modules/books/a.test.ts",
					"src/modules/books/a.test.ts",
				];
			},
			[
				{
					path: "modules[0].ports[0].file",
					message:
						'path "/src/modules/books/payments.ts" starts with "/"; paths are relative to the repository root',
				},
				{
					path: "modules[0].ports[0].adapters[0].module",
					message: '"Shelf" names no module',
				},
				{
					path: "modules[0].ports[0].adapters[0].rates",
					message: "rates name a model twice",
				},
				{
					path: "modules[0].ports[0].adapters[1].runs",
					message: "runs are not sorted, each once",
				},
			],
		],
	])("rejected: %s", (_what, change, expected) => {
		const m = withPorts();
		change(m);
		expect(errors(m)).toEqual(expected);
	});
});

describe("a table belongs to one module", () => {
	function withLedger(tables: string[]): Manifest {
		const m = minimal();
		m.modules.push({
			...first(m.modules),
			name: "Ledger",
			path: "src/modules/ledger",
			entities: [],
			surfaces: [],
			pages: [],
			tables,
		});
		return m;
	}

	test("a table two modules list is one error, at the second's, naming the first", () => {
		expect(errors(withLedger(["ledger_line", "book_view"]))).toEqual([
			{
				path: "modules[1].tables[1]",
				message:
					'table "book_view" is listed by module "Books" too; a table belongs to one module',
			},
		]);
	});

	test("a table one module lists twice is one error; two modules each listing their own tables parse", () => {
		const m = minimal();
		first(m.modules).tables.push("book_fact");
		expect(errors(m)).toEqual([
			{
				path: "modules[0].tables[2]",
				message: 'module "Books" lists table "book_fact" twice',
			},
		]);
		expect(
			parsed(withLedger(["ledger_line"])).modules.map((x) => [
				x.name,
				x.tables,
			]),
		).toEqual([
			["Books", ["book_fact", "book_view"]],
			["Ledger", ["ledger_line"]],
		]);
	});
});
