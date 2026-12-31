import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addCorpus } from "./add-corpus.js";
import {
	addEntity,
	entityFiles,
	samplesFile,
	samplesOf,
} from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import { addGateway } from "./add-gateway.js";
import { addModule } from "./add-module.js";
import { addReadModel } from "./add-read-model.js";
import { addSeo } from "./add-seo.js";
import { addService } from "./add-service.js";
import { addTable } from "./add-table.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const MODULE = "backend/src/modules/Order";
const RULE = `${MODULE}/rule.ts`;
const REGISTRATION = `${MODULE}/registration.ts`;
const REGISTRATIONS = "backend/src/wiring/worker/registrations.ts";

const ENTITY_FILES = [
	"core.test.ts",
	"decide.ts",
	"entities.ts",
	"facts.ts",
	"registration.ts",
	"repository.ts",
	"samples.ts",
	"state.ts",
].map((file) => `${MODULE}/${file}`);

const createRule = (auth: boolean) =>
	[
		"import {",
		"\tanyone,",
		"\trule,",
		"\t// psytogen:rule-imports",
		'} from "@psytogen/flow";',
		"// psytogen:imports",
		"",
		"export const mayCreate = rule(anyone);",
		"",
		"export const CREATE_REFUSED = {",
		`\treason: (id: string) => \`Order \${id}: you may not create it\`,`,
		`\tnext: "${auth ? "sign in as someone who may" : "ask whoever runs this project to let you"}",`,
		"};",
		"// psytogen:rules",
		"",
	].join("\n");

function project(auth = true): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-entity-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		auth,
	});
	return dir;
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string, prefix = ""): Record<string, string> {
	const out: Record<string, string> = {};
	for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
		const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isDirectory()) Object.assign(out, tree(dir, path));
		else out[path] = read(dir, path);
	}
	return out;
}

const flow = (dir: string, module: string) =>
	addFlow(dir, { module, name: "run", flow: "link:/f", runtime: "link:/r" });

describe("entityFiles: the entity's core, substituted", () => {
	test("the eight files; the name only inside strings; no placeholder left", () => {
		const files = entityFiles("Order");
		expect(Object.keys(files).sort()).toEqual(ENTITY_FILES);
		for (const text of Object.values(files)) expect(text).not.toContain("{{");
		expect(files[`${MODULE}/entities.ts`]).toContain('name: "Order",');
		expect(files[`${MODULE}/entities.ts`]).not.toContain("facts:");
		expect(files[`${MODULE}/facts.ts`]).toContain(
			'type: Schema.Literal("OrderCreated"),',
		);
		const samples = files[`${MODULE}/samples.ts`];
		expect(samples).toContain(
			'export const sampleCreate = (id: string, by?: string): Command =>\n\tby === undefined ? { type: "create", id } : { type: "create", id, by };',
		);
		expect(samplesOf("Order")).toBe(`${MODULE}/samples.ts`);
		expect(samplesFile("Order")).toEqual({ [samplesOf("Order")]: samples });
		const repository = files[`${MODULE}/repository.ts`] as string;
		for (const name of ["load", "append"]) {
			expect(repository).toContain(`export const ${name} = repository(\n`);
		}
		expect(repository).not.toMatch(/^export (interface Held|function next)\b/m);
		expect(repository.endsWith("\n// psytogen:repository\n")).toBe(true);
	});
});

describe("addEntity on a module add module wrote", () => {
	for (const auth of [true, false]) {
		test(`${auth ? "with" : "without"} auth: the eight files, the create rule inserted at rule.ts's anchors, and the facts listed in the module's registration and it in the project's; nothing else moves`, () => {
			const dir = project(auth);
			addModule(dir, { name: "Order" });
			const before = tree(dir);
			const result = addEntity(dir, { name: "Order" });
			expect(result.written).toEqual(ENTITY_FILES);
			expect(result.skipped).toEqual([]);
			expect(
				result.insertions.map((i) => [i.file, i.anchor, i.outcome]),
			).toEqual([
				[RULE, "imports", "inserted"],
				[RULE, "rules", "inserted"],
				[REGISTRATION, "registration-imports", "inserted"],
				[REGISTRATION, "facts", "inserted"],
				[REGISTRATIONS, "registration-imports", "inserted"],
				[REGISTRATIONS, "registrations", "inserted"],
			]);
			expect(read(dir, RULE)).toBe(createRule(auth));
			expect(read(dir, REGISTRATION)).toContain(
				'import * as facts from "./facts.ts";\n',
			);
			expect(read(dir, REGISTRATION)).toContain(
				"\tfacts,\n\t// psytogen:facts\n",
			);
			expect(read(dir, REGISTRATIONS)).toContain(
				"registrations = [\n\torderRegistration,\n",
			);
			const after = tree(dir);
			for (const [path, text] of Object.entries(before)) {
				if (path !== RULE && path !== REGISTRATIONS)
					expect(after[path], path).toBe(text);
			}
		});
	}

	test("again: nothing written, nothing inserted, each file skipped", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		const before = tree(dir);
		const again = addEntity(dir, { name: "Order" });
		expect(again).toEqual({
			written: [],
			skipped: ENTITY_FILES,
			insertions: [],
		});
		expect(tree(dir)).toEqual(before);
	});

	test("after a delivery registered the module: the facts join its registration, the module listed once", () => {
		const dir = project();
		for (const name of ["Stock", "Order"]) addModule(dir, { name });
		addEntity(dir, { name: "Stock" });
		flow(dir, "Stock");
		addGateway(dir, {
			module: "Order",
			name: "post",
			reaches: "a mail service",
			delivers: true,
		});
		addEntity(dir, { name: "Order" });
		const registration = read(dir, REGISTRATION);
		expect(registration).toContain("\tflows: [\n\t\tpostDelivery,\n");
		expect(registration).toContain("\tfacts,\n\t// psytogen:facts\n");
		expect(
			read(dir, REGISTRATIONS).match(/^\torderRegistration,$/gm),
		).toHaveLength(1);
	});

	test("after a role's service and a table: the create rule joins their import, one block", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		addService(dir, { module: "Order", name: "audit", access: "role:auditor" });
		addTable(dir, { module: "Order", name: "note" });
		addEntity(dir, { name: "Order" });
		const rule = read(dir, RULE);
		expect(rule.match(/from "@psytogen\/flow";/g)).toHaveLength(1);
		expect(rule).toContain("\tanyone,\n\thasRole,\n\trule,\n");
		expect(rule).toContain("export const mayCreate = rule(anyone);");
		expect(rule.match(/^export const holdsAuditor /gm)).toHaveLength(1);
	});

	test("refused, nothing written: a module absent, naming add module; a module add module did not write; no declaration", () => {
		const dir = project();
		const before = tree(dir);
		expect(() => addEntity(dir, { name: "Order" })).toThrow(
			new Error(
				'the module "Order" is not in this project: no backend/src/modules/Order/module.ts (add it with psytogen add module Order)',
			),
		);
		expect(() => addEntity(dir, { name: "Auth" })).toThrow(
			new Error(
				"add entity is refused, nothing written: backend/src/modules/Auth/module.ts is there, and add module did not write it",
			),
		);
		expect(tree(dir)).toEqual(before);
		const empty = mkdtempSync(join(tmpdir(), "psytogen-add-entity-"));
		made.push(empty);
		expect(() => addEntity(empty, { name: "Order" })).toThrow(
			"add entity needs backend/psytogen.ts under the root",
		);
		expect(readdirSync(empty)).toEqual([]);
	});
});

describe("a module with no entity", () => {
	test("add flow, add seo and add read-model are refused naming add entity, nothing written; add entity, then add flow writes", () => {
		const dir = project(false);
		addModule(dir, { name: "Order" });
		const before = tree(dir);
		const needs = (command: string) =>
			`${command} is refused, nothing written: the module "Order" has no entity, which ${command} needs: no backend/src/modules/Order/entities.ts (add it with psytogen add entity Order)`;
		expect(() => flow(dir, "Order")).toThrow(new Error(needs("add flow")));
		expect(() => addSeo(dir, { module: "Order" })).toThrow(
			new Error(needs("add seo")),
		);
		expect(() =>
			addReadModel(dir, {
				module: "Order",
				name: "totals",
				from: "Order",
				kept: ["after"],
			}),
		).toThrow(new Error(needs("add read-model")));
		expect(tree(dir)).toEqual(before);
		addEntity(dir, { name: "Order" });
		expect(flow(dir, "Order").written).not.toEqual([]);
	});

	test("add corpus is refused: a corpus writes its own module, so it names a name no module holds", () => {
		const dir = project();
		addModule(dir, { name: "Document" });
		const before = tree(dir);
		expect(() =>
			addCorpus(dir, {
				module: "Document",
				read: "owner",
				write: "signed-in",
				flow: "link:/f",
				runtime: "link:/r",
				model: "link:/model",
			}),
		).toThrow(
			new Error(
				'add corpus is refused, nothing written: the module "Document" is there with no entity (no backend/src/modules/Document/entities.ts), and a corpus writes its own module, entity and rules: add the corpus under a module name the project does not hold',
			),
		);
		expect(tree(dir)).toEqual(before);
	});
});
