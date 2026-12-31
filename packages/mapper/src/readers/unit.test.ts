import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { READERS } from "../check-output.js";
import type { Manifest } from "../manifest.js";
import { fastifyTrpc, READER_UNITS } from "./index.js";
import { composeReadings, type Reading, type UnitReading } from "./unit.js";

function reading(more: Partial<Reading> = {}): Reading {
	return {
		sightings: [],
		sessions: false,
		tables: [],
		pages: [],
		unresolved: [],
		writes: [],
		...more,
	};
}

function answer(r: Reading, clients: string[] = []): UnitReading {
	return { reading: r, scope: { clients } };
}

describe("a reader's units, composed", () => {
	test("a list of one answers its unit's answer, the same object", () => {
		const only = answer(
			reading({
				unresolved: [
					{ file: "a.ts", text: "x" },
					{ file: "a.ts", text: "x" },
				],
				flows: [],
			}),
			["client"],
		);
		expect(composeReadings([{ name: "only", answer: only }])).toBe(only);
	});

	test("two units: each list in list order, each unit's own order kept; a later unit's entry equal to an earlier unit's dropped; two equal entries within one unit kept", () => {
		const first = reading({
			sightings: [
				{ kind: "surface", name: "b", binding: "trpc", file: "b.ts" },
				{ kind: "surface", name: "a", binding: "trpc", file: "a.ts" },
			],
			flows: [
				{ name: "z", file: "z.ts" },
				{ name: "z", file: "z.ts" },
			],
			unresolved: [{ file: "u.ts", text: "one" }],
		});
		const second = reading({
			sightings: [
				{ kind: "surface", name: "a", binding: "trpc", file: "a.ts" },
				{ kind: "surface", name: "c", binding: "trpc", file: "c.ts" },
			],
			flows: [
				{ name: "z", file: "z.ts" },
				{ name: "y", file: "y.ts" },
			],
			unresolved: [
				{ file: "u.ts", text: "one" },
				{ file: "u.ts", text: "two" },
			],
		});
		const { reading: merged } = composeReadings([
			{ name: "first", answer: answer(first) },
			{ name: "second", answer: answer(second) },
		]);
		expect(merged.sightings.map((s) => s.name)).toEqual(["b", "a", "c"]);
		expect(merged.flows?.map((f) => f.name)).toEqual(["z", "z", "y"]);
		expect(merged.unresolved.map((u) => u.text)).toEqual(["one", "two"]);
	});

	test("tableReads merged as reads are: each unit's in list order, an entry equal to an earlier unit's dropped; absent when the merge is empty", () => {
		const chunks = { table: "chunks", file: "a.ts" };
		const facts = { table: "facts", file: "b.ts" };
		const { reading: merged } = composeReadings([
			{ name: "first", answer: answer(reading({ tableReads: [chunks] })) },
			{
				name: "second",
				answer: answer(reading({ tableReads: [facts, chunks] })),
			},
		]);
		expect(merged.tableReads).toEqual([chunks, facts]);
		const { reading: none } = composeReadings([
			{ name: "first", answer: answer(reading({ tableReads: [] })) },
			{ name: "second", answer: answer(reading()) },
		]);
		expect("tableReads" in none).toBe(false);
	});

	test("handlers merged as reads are: each unit's in list order, an entry equal to an earlier unit's dropped; absent when the merge is empty", () => {
		const place = {
			surface: "order.place",
			binding: "trpc" as const,
			file: "router.ts",
			writes: [{ append: true as const, file: "router.ts" }],
			reads: [{ journal: true as const, file: "router.ts" }],
		};
		const list = {
			surface: "order.list",
			binding: "trpc" as const,
			file: "router.ts",
			writes: [],
			reads: [],
		};
		const { reading: merged } = composeReadings([
			{ name: "first", answer: answer(reading({ handlers: [place] })) },
			{
				name: "second",
				answer: answer(reading({ handlers: [list, place] })),
			},
		]);
		expect(merged.handlers).toEqual([place, list]);
		const { reading: none } = composeReadings([
			{ name: "first", answer: answer(reading({ handlers: [] })) },
			{ name: "second", answer: answer(reading()) },
		]);
		expect("handlers" in none).toBe(false);
	});

	test("schema the first unit's that gives one; absent when none does", () => {
		const schema = { file: "backend/prisma/schema.prisma", models: [] };
		const later = { file: "other/schema.prisma" };
		const composed = composeReadings([
			{ name: "first", answer: answer(reading()) },
			{ name: "second", answer: answer(reading({ schema })) },
			{ name: "third", answer: answer(reading({ schema: later })) },
		]);
		expect(composed.reading.schema).toBe(schema);
		const none = composeReadings([
			{ name: "first", answer: answer(reading()) },
			{ name: "second", answer: answer(reading()) },
		]);
		expect("schema" in none.reading).toBe(false);
	});

	test("sessions when any unit's; the scope's clients each once, in list order; an optional list absent when no unit gives one or the merge is empty", () => {
		const composed = composeReadings([
			{
				name: "first",
				answer: answer(reading({ reads: [] }), ["web"]),
			},
			{
				name: "second",
				answer: answer(
					reading({ sessions: true, tools: [{ name: "t", file: "t.ts" }] }),
					["admin", "web"],
				),
			},
		]);
		expect(composed.reading.sessions).toBe(true);
		expect(composed.scope.clients).toEqual(["web", "admin"]);
		expect(composed.reading.tools).toEqual([{ name: "t", file: "t.ts" }]);
		expect("flows" in composed.reading).toBe(false);
		expect("reads" in composed.reading).toBe(false);
	});

	test("templates, merged as each unit's in list order: present, [] included, whenever any unit gave it; absent when none did", () => {
		const sighting = (name: string) => ({
			module: "Mail",
			name,
			directory: `m/templates/${name}`,
			files: {},
			hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		});
		const none = composeReadings([
			{ name: "server", answer: answer(reading()) },
			{ name: "templates", answer: answer(reading({ templates: [] })) },
		]);
		expect(none.reading.templates).toEqual([]);
		const two = composeReadings([
			{
				name: "first",
				answer: answer(reading({ templates: [sighting("b")] })),
			},
			{ name: "server", answer: answer(reading()) },
			{
				name: "second",
				answer: answer(reading({ templates: [sighting("a")] })),
			},
		]);
		expect(two.reading.templates?.map((t) => t.name)).toEqual(["b", "a"]);
		const absent = composeReadings([
			{ name: "first", answer: answer(reading()) },
			{ name: "second", answer: answer(reading()) },
		]);
		expect("templates" in absent.reading).toBe(false);
	});

	test("ports: each unit's entries in list order, absent when no unit gives one", () => {
		const port = (name: string) => ({
			name,
			module: "Shop",
			file: `shop/ports/${name}.ts`,
			contract: `${name}Port.contract`,
			members: [],
			adapters: [],
		});
		const one = port("payments");
		const two = port("mailer");
		const merged = composeReadings([
			{ name: "first", answer: answer(reading({ ports: [one] })) },
			{ name: "second", answer: answer(reading()) },
			{ name: "third", answer: answer(reading({ ports: [two] })) },
		]);
		expect(merged.reading.ports).toEqual([one, two]);
		const absent = composeReadings([
			{ name: "first", answer: answer(reading()) },
			{ name: "second", answer: answer(reading()) },
		]);
		expect("ports" in absent.reading).toBe(false);
	});

	test("the lists: every reader but none names one, the one list fastify-trpc: the server unit, then entry-points, template-calls, facts, command-registry, port-calls, database-takers and policies, last", () => {
		expect(Object.keys(READER_UNITS).sort()).toEqual(
			READERS.filter((r) => r !== "none").sort(),
		);
		expect(
			Object.entries(READER_UNITS).map(([reader, units]) => [
				reader,
				units.map((u) => u.name),
			]),
		).toEqual([
			[
				"fastify-trpc",
				[
					"fastify-trpc",
					"entry-points",
					"template-calls",
					"facts",
					"command-registry",
					"port-calls",
					"database-takers",
					"policies",
				],
			],
		]);
	});

	test("the server unit, where its source root is no directory, throws one line, naming the source root and the service's path", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-unit-"));
		const manifest: Manifest = {
			version: 3,
			service: { name: "api", path: "api" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
		};
		try {
			expect(() =>
				fastifyTrpc.read({
					root,
					service: "api",
					tree: { root, files: [], external: [] },
					manifest,
					options: { server: "api/src" },
				}),
			).toThrow(
				`the reader fastify-trpc found no server at api/src; the service's path is "api"`,
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("the server unit, where its schema file is no file and Prisma's schema folder beside it holds a .prisma file, throws one line naming both; a folder holding none, or a schema file beside a folder, reads as before", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-unit-"));
		const manifest: Manifest = {
			version: 3,
			service: { name: "api", path: "api" },
			layers: [],
			clients: [],
			stores: [],
			modules: [],
			unmanaged: { modules: [], files: [] },
		};
		const read = () =>
			fastifyTrpc.read({
				root,
				service: "api",
				tree: { root, files: [], external: [] },
				manifest,
				options: { server: "api/src", schema: "api/prisma/schema.prisma" },
			});
		try {
			mkdirSync(join(root, "api/src"), { recursive: true });
			mkdirSync(join(root, "api/prisma/schema/nested"), { recursive: true });
			writeFileSync(join(root, "api/prisma/schema/notes.txt"), "");
			expect(read).not.toThrow();
			writeFileSync(
				join(root, "api/prisma/schema/nested/main.prisma"),
				"model Order {\n  id String @id\n}\n",
			);
			expect(read).toThrow(
				"the reader fastify-trpc reads one schema file, api/prisma/schema.prisma; it found the folder api/prisma/schema",
			);
			writeFileSync(
				join(root, "api/prisma/schema.prisma"),
				"model Order {\n  id String @id\n}\n",
			);
			expect(read().reading.tables.map((t) => t.name)).toEqual(["Order"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
