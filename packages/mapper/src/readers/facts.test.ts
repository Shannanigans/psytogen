import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { extract } from "../extract.js";
import type { Manifest, ManifestModule } from "../manifest.js";
import { readTree } from "../tree.js";
import type { Entity } from "../vocabulary.js";
import { factKindsOf, facts, readFacts } from "./facts.js";
import { readWith } from "./index.js";
import type { UnitInput } from "./unit.js";

const FIXTURE = fileURLToPath(
	new URL("../../fixtures/facts/", import.meta.url),
);

const TEMPLATES = fileURLToPath(
	new URL("../../../generator/templates/", import.meta.url),
);

const GENERATED = fileURLToPath(
	new URL("../../../generator/fixtures/add-flow/backend/", import.meta.url),
);

const TEMPLATE = join(TEMPLATES, "entity/facts.ts");

function entity(name: string, module: string): Entity {
	return { kind: "entity", name, module, history: true, tables: [] };
}

function module(
	name: string,
	path: string,
	entities: readonly string[] = [name],
): ManifestModule {
	return {
		kind: "module",
		name,
		path,
		layer: "modules",
		imports: [],
		pages: [],
		tables: [],
		entities: entities.map((e) => entity(e, name)),
		surfaces: [],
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

function input(root: string, m: Manifest): UnitInput {
	return {
		root,
		service: "",
		tree: { root, files: [], external: [] },
		manifest: m,
		options: {
			server: "src",
			schema: "prisma/schema.prisma",
			packages: [],
		},
	};
}

function scratch(files: Record<string, string>, run: (root: string) => void) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-facts-"));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		run(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function readOne(text: string, entities: readonly string[] = ["M"]) {
	let out: ReturnType<typeof readFacts>["reading"] | undefined;
	scratch({ "m/facts.ts": text }, (root) => {
		out = readFacts(input(root, manifest(module("M", "m", entities)))).reading;
	});
	if (out === undefined) throw new Error("not read");
	return out;
}

describe("the unit facts", () => {
	test("the generator's template, its name substituted, reads its one kind and its fields: OrderCreated, id and by optional", () => {
		const text = readFileSync(TEMPLATE, "utf8").split("{{Name}}").join("Order");
		scratch({ "backend/src/modules/Order/facts.ts": text }, (root) => {
			const { reading } = readFacts(
				input(root, manifest(module("Order", "backend/src/modules/Order"))),
			);
			expect(reading.facts).toEqual([
				{
					module: "Order",
					entity: "Order",
					file: "backend/src/modules/Order/facts.ts",
					facts: [
						{
							name: "OrderCreated",
							fields: [
								{ name: "id", type: "Schema.String" },
								{ name: "by", type: "Schema.String", optional: true },
							],
							marks: { by: { mark: "person" } },
						},
					],
				},
			]);
			expect(reading.unresolved).toEqual([]);
		});
	});

	test("the agents' and a corpus's templates read every fact's fields with no line: a type written over several lines read on one, as written but its layout", () => {
		const agent = readOne(
			readFileSync(join(TEMPLATES, "agent/module/facts.ts"), "utf8"),
		);
		expect(agent.unresolved).toEqual([]);
		expect(agent.facts?.[0]?.facts).toEqual([
			{
				name: "AgentConfigured",
				fields: [
					{ name: "id", type: "Schema.String" },
					{ name: "persona", type: "Schema.String" },
					{ name: "model", type: "Schema.String" },
					{ name: "tools", type: "Schema.Array(Schema.String)" },
					{
						name: "delegates",
						type: "Schema.Array(Schema.String)",
						optional: true,
					},
					{ name: "responsibilities", type: "Schema.String", optional: true },
					{ name: "role", type: "Schema.String", optional: true },
					{
						name: "callers",
						type: "Schema.Array(Schema.String)",
						optional: true,
					},
					{ name: "by", type: "Schema.String" },
				],
				marks: { by: { mark: "person" } },
			},
			{
				name: "AgentRetired",
				fields: [{ name: "by", type: "Schema.String" }],
				marks: { by: { mark: "person" } },
			},
		]);
		const corpus = readOne(
			readFileSync(join(TEMPLATES, "corpus/module/facts.ts"), "utf8")
				.split("{{Module}}")
				.join("Document"),
		);
		expect(corpus.unresolved).toEqual([]);
		const facts = corpus.facts?.[0]?.facts ?? [];
		expect(facts.map((f) => [f.name, f.fields?.length])).toEqual([
			["DocumentEmbedded", 4],
			["DocumentIndexed", 1],
			["DocumentReceived", 4],
			["DocumentReplaced", 2],
			["DocumentSplit", 1],
			["DocumentWithdrawn", 0],
		]);
		const ge = "Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))";
		expect(facts.find((f) => f.name === "DocumentSplit")?.fields).toEqual([
			{
				name: "chunks",
				type: `Schema.Array(Schema.Struct({ index: ${ge}, start: ${ge}, end: ${ge}, hash: Schema.String, text: Schema.String }))`,
			},
		]);
	});

	test.each([
		["a spread", "...Base.fields", "...Base.fields"],
		["a computed key", '["at"]: Schema.String', '["at"]: Schema.String'],
		["a shorthand", "at", "at"],
		["a method", "at() { return 1; }", "at() { return 1; }"],
	])(
		"a field written as %s: one line at the file naming the form, the fact's kind read and its fields not",
		(_, field, line) => {
			const reading = readOne(
				[
					'import { Schema } from "effect";',
					"const at = Schema.String;",
					"const Base = Schema.Struct({ id: Schema.String });",
					`const Placed = Schema.Struct({ type: Schema.Literal("Placed"), ${field} });`,
					'const Shipped = Schema.Struct({ type: Schema.Literal("Shipped"), id: Schema.String });',
					"export const Fact = Schema.Union([Placed, Shipped]);",
					"",
				].join("\n"),
			);
			expect(reading.unresolved).toEqual([
				{
					file: "m/facts.ts",
					text: `a field of Placed is not <name>: <type>: ${line}`,
				},
			]);
			expect(reading.facts?.[0]?.facts).toEqual([
				{ name: "Placed" },
				{ name: "Shipped", fields: [{ name: "id", type: "Schema.String" }] },
			]);
		},
	);

	test("factKindsOf reads one file's text by the same rule: each member's type, never another field's literal; undefined for a file it reads no kind from or that does not parse", () => {
		const text = readFileSync(TEMPLATE, "utf8").split("{{Name}}").join("Order");
		expect(factKindsOf("facts.ts", text)).toEqual(["OrderCreated"]);
		expect(
			factKindsOf(
				"facts.ts",
				[
					'import { Schema } from "effect";',
					'const Split = Schema.Struct({ type: Schema.Literal("Split"), encoding: Schema.Literal("f16") });',
					"export const Fact = Schema.Union([Split]);",
				].join("\n"),
			),
		).toEqual(["Split"]);
		expect(factKindsOf("facts.ts", "export const Fact = 1;")).toBeUndefined();
		expect(factKindsOf("facts.ts", "export const = ;")).toBeUndefined();
	});

	test("inline members and same-file consts, mixed, read each kind once, sorted, with its fields; nothing else is read", () => {
		const reading = readOne(
			[
				'import { Schema } from "effect";',
				'const Shipped = Schema.Struct({ type: Schema.Literal("Shipped"), at: Schema.String });',
				'export const Placed = Schema.Struct({ type: Schema.Literal("Placed") });',
				"export const Fact = Schema.Union([",
				'\tShipped, Schema.Struct({ type: Schema.Literal("Archived") }), Placed, Shipped,',
				"]) satisfies unknown;",
				"",
			].join("\n"),
		);
		expect(reading.facts).toEqual([
			{
				module: "M",
				entity: "M",
				file: "m/facts.ts",
				facts: [
					{ name: "Archived", fields: [] },
					{ name: "Placed", fields: [] },
					{
						name: "Shipped",
						fields: [{ name: "at", type: "Schema.String" }],
					},
				],
			},
		]);
		expect(reading).toMatchObject({
			sightings: [],
			sessions: false,
			tables: [],
			pages: [],
			unresolved: [],
			writes: [],
		});
	});

	const UNION =
		'Fact is not Schema.Union([Schema.Struct({ type: Schema.Literal("<kind>"), … })])';
	const MEMBER =
		'a member of Fact is not Schema.Struct({ type: Schema.Literal("<kind>"), … })';

	test.each([
		[
			"zod's discriminated union",
			[
				'import { z } from "zod";',
				'export const Fact = z.discriminatedUnion("type", [z.object({ type: z.literal("A") })]);',
			],
			`${UNION}: Fact = z.discriminatedUnion("type", [z.object({ type: z.literal("A") })])`,
		],
		[
			"Schema imported under another name",
			[
				'import { Schema as S } from "effect";',
				'export const Fact = S.Union([S.Struct({ type: S.Literal("A") })]);',
			],
			`${UNION}: Fact = S.Union([S.Struct({ type: S.Literal("A") })])`,
		],
		[
			"a spread member",
			[
				'import { Schema } from "effect";',
				'const base = [Schema.Struct({ type: Schema.Literal("A") })];',
				'export const Fact = Schema.Union([...base, Schema.Struct({ type: Schema.Literal("B") })]);',
			],
			`${MEMBER}: ...base`,
		],
		[
			"an imported member",
			[
				'import { Schema } from "effect";',
				'import { Shipped } from "./kinds.js";',
				"export const Fact = Schema.Union([Shipped]);",
			],
			`${MEMBER}: Shipped`,
		],
		[
			"a member keyed other than type",
			[
				'import { Schema } from "effect";',
				'export const Fact = Schema.Union([Schema.Struct({ kind: Schema.Literal("A") })]);',
			],
			`${MEMBER}: Schema.Struct({ kind: Schema.Literal("A") })`,
		],
		[
			"an .annotate(…)d member",
			[
				'import { Schema } from "effect";',
				'export const Fact = Schema.Union([Schema.Struct({ type: Schema.Literal("A") }).annotate({})]);',
			],
			`${MEMBER}: Schema.Struct({ type: Schema.Literal("A") }).annotate({})`,
		],
		[
			"no exported const Fact: a re-export",
			[
				'import { Schema } from "effect";',
				'export { Fact } from "./kinds.js";',
				"export const Other = Schema.Union([]);",
			],
			"facts.ts exports no const Fact",
		],
		[
			"a kind named by a variable",
			[
				'import { Schema } from "effect";',
				'const KIND = "A";',
				"export const Fact = Schema.Union([Schema.Struct({ type: Schema.Literal(KIND) })]);",
			],
			`${MEMBER}: Schema.Struct({ type: Schema.Literal(KIND) })`,
		],
	])("%s: one unread line at the file, and no kind read", (_, lines, text) => {
		const reading = readOne([...lines, ""].join("\n"));
		expect(reading.unresolved).toEqual([{ file: "m/facts.ts", text }]);
		expect("facts" in reading).toBe(false);
	});

	test("a module declaring two entities: one unread line naming the module and the count, and no kind read", () => {
		const reading = readOne(
			[
				'import { Schema } from "effect";',
				'export const Fact = Schema.Union([Schema.Struct({ type: Schema.Literal("A") })]);',
				"",
			].join("\n"),
			["M", "N"],
		);
		expect(reading.unresolved).toEqual([
			{
				file: "m/facts.ts",
				text: "the facts are of no one entity: module M declares 2",
			},
		]);
		expect("facts" in reading).toBe(false);
	});

	test("a module whose directory holds no facts.ts: nothing read and no line", () => {
		scratch({ "m/state.ts": "export const x = 1;\n" }, (root) => {
			const { reading, scope } = facts.read(
				input(root, manifest(module("M", "m"))),
			);
			expect("facts" in reading).toBe(false);
			expect(reading.unresolved).toEqual([]);
			expect(scope).toEqual({ clients: [] });
		});
	});

	test("facts the module's registration does not list, or whose module's registration the project's list does not, are unlisted there; as add entity writes both they are listed, and nowhere unlisted where the server holds no such list", () => {
		const path = "src/modules/Order";
		const own = `${path}/registration.ts`;
		const registrations = "src/wiring/worker/registrations.ts";
		const generated = (file: string) =>
			readFileSync(join(GENERATED, file), "utf8");
		const unlisted = (files: Record<string, string>) => {
			let out: unknown;
			const text = readFileSync(TEMPLATE, "utf8").replaceAll(
				"{{Name}}",
				"Order",
			);
			scratch({ [`${path}/facts.ts`]: text, ...files }, (root) => {
				const { reading } = readFacts(
					input(root, manifest(module("Order", path))),
				);
				out = reading.facts?.[0]?.unlisted;
			});
			return out;
		};
		const both = {
			[own]: generated(own),
			[registrations]: generated(registrations),
		};
		expect(unlisted(both)).toBeUndefined();
		expect(
			unlisted({
				...both,
				[own]: both[own]?.replace("\tfacts,\n", "") ?? "",
			}),
		).toEqual({ by: own, list: "facts" });
		expect(unlisted({ [registrations]: generated(registrations) })).toEqual({
			by: own,
			list: "facts",
		});
		expect(
			unlisted({
				...both,
				[registrations]:
					both[registrations]?.replace("\torderRegistration,\n", "") ?? "",
			}),
		).toEqual({ by: registrations, list: "registrations" });
		expect(unlisted({ [own]: generated(own) })).toBeUndefined();
	});

	test("the fixture facts through the composed reader fastify-trpc: Order's facts read, Stock's one unread line", async () => {
		const { manifest: m, settings } = await extract(FIXTURE, {
			service: "backend",
		});
		const { reading } = readWith("fastify-trpc", {
			root: FIXTURE,
			service: "backend",
			tree: readTree(FIXTURE, {
				include: settings.include ?? [],
				external: [],
			}),
			manifest: m,
			options: {
				server: "backend/src",
				schema: "backend/prisma/schema.prisma",
				packages: [],
			},
		});
		const id = [{ name: "id", type: "Schema.String" }];
		expect(reading.facts).toEqual([
			{
				module: "Order",
				entity: "Order",
				file: "backend/src/modules/Order/facts.ts",
				facts: [
					{ name: "OrderPlaced", fields: id },
					{ name: "OrderShipped", fields: id },
				],
			},
		]);
		expect(reading.unresolved).toEqual([
			{
				file: "backend/src/modules/Stock/facts.ts",
				text: 'Fact is not Schema.Union([Schema.Struct({ type: Schema.Literal("<kind>"), … })]): Fact = z.union([Counted])',
			},
		]);
	});
});
