import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CallExpression } from "oxc-parser";
import { afterAll, describe, expect, test } from "vitest";
import { localBinding, StoreValues } from "./origin.js";
import { type AnyNode, identifierName, parse, walk } from "./syntax.js";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function probed(...text: string[]): string[] {
	const root = mkdtempSync(join(tmpdir(), "psytogen-store-"));
	roots.push(root);
	writeFileSync(
		join(root, "main.ts"),
		[
			'import { query, stageStatement, type PostgresStore, type Store, type StoreReads } from "@psytogen/flow";',
			'import type * as flow from "@psytogen/flow";',
			...text,
		].join("\n"),
	);
	const main = parse(root, "main.ts");
	const values = new StoreValues();
	const found: string[] = [];
	walk(main.program, (node: AnyNode) => {
		if (node.type !== "CallExpression") return;
		const call = node as unknown as CallExpression;
		if (identifierName(call.callee) !== "probe") return;
		found.push(values.of(main, call.arguments[0]) ?? "none");
	});
	return found;
}

describe("the store's values, in the forms the templates write", () => {
	test('a store by its annotation, an alias of the file among them; its tag by PostgresStore["sql"], its member sql or a pattern\'s, and the parameter stageStatement or query hands', () => {
		expect(
			probed(
				'type Sql = PostgresStore["sql"];',
				"type Reads = StoreReads;",
				'export function f(a: Store, b: PostgresStore, c: Reads, d: Sql, e: PostgresStore["sql"]) {',
				"\tprobe(a); probe(b); probe(c); probe(d); probe(e);",
				"\tconst tag = b.sql; const { sql } = b;",
				'\tprobe(tag); probe(sql); probe(b["sql"]);',
				"}",
				"stageStatement((sql) => probe(sql));",
				"query((sql) => probe(sql));",
			),
		).toEqual([
			"Store",
			"PostgresStore",
			"StoreReads",
			"sql",
			"sql",
			"sql",
			"sql",
			"sql",
			"stageStatement",
			"query",
		]);
	});

	test("anything else is none: another type naming the store and its member, a call, a function's return, a type literal's member, a second parameter, a store's other member", () => {
		expect(
			probed(
				"type Held<T> = T;",
				"const make = (): Store => ({}) as Store;",
				"export function f(a: Readonly<Store>, b: Store | undefined, c: { store: Store }, d: flow.PostgresStore, e: Held<Store>, g: { sql: string }) {",
				"\tprobe(a); probe(b); probe(c.store); probe(d); probe(e);",
				"\tprobe(make()); const m = make(); probe(m); probe(g.sql); probe(b.load);",
				"}",
				"stageStatement((sql, other) => probe(other));",
				"const store: StoreReads = {} as StoreReads;",
				"probe(store.sql);",
			),
		).toEqual(Array(11).fill("none"));
	});
});

describe("localBinding: a name's binding where it stands, when a scope inside the file's top level declares it", () => {
	function bindings(text: string): string[] {
		const root = mkdtempSync(join(tmpdir(), "psytogen-local-"));
		roots.push(root);
		writeFileSync(join(root, "main.ts"), text);
		const main = parse(root, "main.ts");
		const found: string[] = [];
		walk(main.program, (node: AnyNode) => {
			if (node.type !== "CallExpression") return;
			const call = node as unknown as CallExpression;
			if (identifierName(call.callee) !== "probe") return;
			const id = call.arguments[0] as unknown as AnyNode;
			const bound = localBinding(main, identifierName(id) ?? "", id);
			found.push(
				bound === undefined
					? "top"
					: bound.kind === "variable"
						? `variable ${bound.keyword}`
						: bound.kind,
			);
		});
		return found;
	}

	test("a parameter, a block's const, a loop's, a switch's and a catch's binding, a var of the enclosing function and a nested function are each answered", () => {
		expect(
			bindings(
				[
					"export function f(param: number) {",
					"\tprobe(param);",
					"\t{",
					"\t\tconst inBlock = 1;",
					"\t\tprobe(inBlock);",
					"\t}",
					"\tfor (const item of [1]) probe(item);",
					"\tfor (let i = 0; i < 1; i++) probe(i);",
					"\tswitch (param) {",
					"\t\tcase 1:",
					"\t\t\tlet inCase = 1;",
					"\t\t\tprobe(inCase);",
					"\t}",
					"\ttry {",
					"\t} catch (error) {",
					"\t\tprobe(error);",
					"\t}",
					"\tif (param) {",
					"\t\tvar hoisted = 1;",
					"\t}",
					"\tprobe(hoisted);",
					"\tfunction nested() {}",
					"\tprobe(nested);",
					"}",
				].join("\n"),
			),
		).toEqual([
			"parameter",
			"variable const",
			"variable const",
			"variable let",
			"variable let",
			"other",
			"variable var",
			"function",
		]);
	});

	test("a name the top level binds (a declaration or an import), a global and a name used at the top level answer nothing; of two locals the innermost is answered", () => {
		expect(
			bindings(
				[
					'import { imported } from "./x.ts";',
					"const declared = 1;",
					"function top() {}",
					"probe(declared);",
					"export function f() {",
					"\tconst inner = 1;",
					"\tprobe(imported);",
					"\tprobe(declared);",
					"\tprobe(top);",
					"\tprobe(JSON);",
					"\t{",
					"\t\tlet inner = 2;",
					"\t\tprobe(inner);",
					"\t}",
					"\tprobe(inner);",
					"}",
					"probe(inner);",
				].join("\n"),
			),
		).toEqual([
			"top",
			"top",
			"top",
			"top",
			"top",
			"variable let",
			"variable const",
			"top",
		]);
	});
});
