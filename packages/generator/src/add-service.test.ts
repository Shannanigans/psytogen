import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addEntity } from "./add-entity.js";
import { addModule } from "./add-module.js";
import {
	addService,
	serviceAlias,
	serviceNameProblem,
	serviceOptionsProblem,
	servicePath,
	serviceTestText,
	serviceText,
} from "./add-service.js";
import { addTable } from "./add-table.js";
import { newProject } from "./new-project.js";
import { roleConstant } from "./roles.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function project(auth = true): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-service-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		auth,
	});
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	return dir;
}

function tree(dir: string, prefix = ""): Record<string, string> {
	const files: Record<string, string> = {};
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			Object.assign(files, tree(dir, path));
		} else {
			files[path] = readFileSync(join(dir, path), "utf8");
		}
	}
	return files;
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const ROLES = "backend/src/providers/procedures/roles.ts";
const TRPC = "backend/src/providers/procedures/trpc.ts";
const RULE = "backend/src/modules/Order/rule.ts";
const hole = (name: string) => ["$", "{", name, "}"].join("");

describe("the service's name", () => {
	test("a lower-case letter, then letters and digits: taken; anything else refused", () => {
		expect(serviceNameProblem("lookup")).toBeUndefined();
		expect(serviceNameProblem("findBy2")).toBeUndefined();
		expect(serviceNameProblem("Lookup")).toContain("lower-case letter");
		expect(serviceNameProblem("find-by")).toContain("lower-case letter");
	});

	test("a word JavaScript reserves, and the names the file binds besides it, refused", () => {
		for (const name of ["delete", "new", "default", "service", "refuse"]) {
			expect(serviceNameProblem(name)).toContain("is refused");
		}
	});

	test("33 characters refused where no formatter runs, taken where one does", () => {
		const long = `a${"b".repeat(32)}`;
		expect(serviceNameProblem(long)).toContain("longer than 32");
		expect(serviceNameProblem(long, { formatted: true })).toBeUndefined();
	});

	test("its path, and the name a surface imports it under", () => {
		expect(servicePath("Order", "lookup")).toBe(
			"backend/src/modules/Order/services/lookup.ts",
		);
		expect(serviceAlias("Order", "lookup")).toBe("orderLookup");
		expect(serviceAlias("BillingAccount", "get")).toBe("billingAccountGet");
	});
});

describe("--access", () => {
	test("role:<name> taken; signed-in and anyone refused as a surface's gate", () => {
		const options = { module: "Order", name: "lookup" };
		expect(
			serviceOptionsProblem({ ...options, access: "role:admin" }),
		).toBeUndefined();
		for (const access of ["signed-in", "anyone"]) {
			expect(serviceOptionsProblem({ ...options, access })).toContain(
				"a surface's gate",
			);
		}
		expect(
			serviceOptionsProblem({ ...options, access: "role:Admin" }),
		).toBeDefined();
	});

	test("a role whose name in roles.ts would be the list of roles or a rule's words refused", () => {
		const options = { module: "Order", name: "lookup" };
		for (const [role, told] of [
			["roles", "ROLES, is the list of roles there"],
			["refused", "REFUSED, is a rule's words"],
			["createRefused", "CREATE_REFUSED, is a rule's words"],
			["holdsAbRefused", "HOLDS_AB_REFUSED, is a rule's words"],
		] as const) {
			expect(
				serviceOptionsProblem({ ...options, access: `role:${role}` }),
			).toContain(told);
		}
		expect(
			serviceOptionsProblem({ ...options, access: "role:unrefused" }),
		).toBeUndefined();
	});
});

describe("addService", () => {
	test("the placeholder: one service bound to the name, answering the id it is given; a second run writes nothing", () => {
		const dir = project();
		const first = addService(dir, { module: "Order", name: "lookup" });
		expect(first.written).toEqual([servicePath("Order", "lookup")]);
		expect(first.insertions).toEqual([]);
		const text = read(dir, servicePath("Order", "lookup"));
		expect(text).toBe(serviceText("lookup"));
		expect(text).toContain('import { service } from "@psytogen/flow";\n');
		expect(text).toContain(
			'export const lookup = service({\n\tname: "lookup",\n\tdescription: "Answers the id it is given.",\n\tinput: Schema.Struct({ id: Schema.String }),\n\trun: ({ id }) =>\n\t\tEffect.gen(function* () {\n\t\t\treturn { id };\n\t\t}),\n});\n',
		);
		const before = tree(dir);
		const second = addService(dir, { module: "Order", name: "lookup" });
		expect(second.written).toEqual([]);
		expect(second.skipped).toEqual([servicePath("Order", "lookup")]);
		expect(tree(dir)).toEqual(before);
	});

	test("--stream: a stream sending the id once", () => {
		const dir = project();
		addService(dir, { module: "Order", name: "watch", stream: true });
		const text = read(dir, servicePath("Order", "watch"));
		expect(text).toContain(
			'import { Effect, Schema, Stream } from "effect";\n',
		);
		expect(text).toContain(
			"\trun: ({ id }) =>\n\t\tEffect.gen(function* () {\n\t\t\treturn Stream.make({ id });\n\t\t}),\n",
		);
	});

	test("a role new wrote: the service asks the module's rule for it before anything else, refusing in the rule's words; its test beside it; roles.ts byte-equal", () => {
		const dir = project();
		const roles = read(dir, ROLES);
		const result = addService(dir, {
			module: "Order",
			name: "purge",
			access: "role:admin",
		});
		const text = read(dir, servicePath("Order", "purge"));
		expect(text).toContain(
			'import { HOLDS_ADMIN_REFUSED, holdsAdmin } from "../rule.ts";\n',
		);
		expect(text).toContain(
			"\t\t\tif (!holdsAdmin(yield* Caller)) {\n\t\t\t\treturn yield* refuse(\n\t\t\t\t\tHOLDS_ADMIN_REFUSED.reason,\n\t\t\t\t\tHOLDS_ADMIN_REFUSED.next,\n\t\t\t\t);\n\t\t\t}\n",
		);
		expect(read(dir, RULE)).toContain(
			`export const holdsAdmin = rule(hasRole(ADMIN));\n\nexport const HOLDS_ADMIN_REFUSED = {\n\treason: \`this service is for a person holding the role ${hole("ADMIN")}\`,\n`,
		);
		expect(
			read(dir, servicePath("Order", "purge").replace(/\.ts$/, ".test.ts")),
		).toContain(
			'\t\t\t\t: { _tag: "Failure", failure: HOLDS_ADMIN_REFUSED },\n',
		);
		expect(result.insertions.map((each) => each.outcome)).toEqual([
			"present",
			"present",
			"inserted",
			"inserted",
			"present",
			"inserted",
		]);
		expect(read(dir, ROLES)).toBe(roles);
		expect(read(dir, TRPC)).not.toContain("ADMIN");
	});

	test("a role's name past 80 columns in the test's one-name import: on one line, as Biome prints it", () => {
		expect(serviceTestText("vet", "aBcDeFgHiJkLmNoP")).toContain(
			'\nimport { A_BC_DE_FG_HI_JK_LM_NO_P } from "../../../providers/procedures/roles.ts";\n',
		);
	});

	test("a role's first use: its name at roles.ts's anchor, its rule and its import in the module's rule.ts, each once; a second service of the role changes neither", () => {
		const dir = project();
		addService(dir, {
			module: "Order",
			name: "bill",
			access: "role:billingManager",
		});
		expect(roleConstant("billingManager")).toBe("BILLING_MANAGER");
		const roles = read(dir, ROLES);
		expect(roles).toContain(
			'export const BILLING_MANAGER = "billingManager";\n// psytogen:roles',
		);
		expect(roles).toContain("\tBILLING_MANAGER,\n\t// psytogen:role-list");
		const rule = read(dir, RULE);
		expect(rule.match(/BILLING_MANAGER,/g)).toHaveLength(1);
		expect(rule).toContain(
			"export const holdsBillingManager = rule(hasRole(BILLING_MANAGER));\n",
		);
		expect(read(dir, TRPC)).not.toContain("BILLING_MANAGER");
		expect(read(dir, servicePath("Order", "bill"))).toContain(
			"if (!holdsBillingManager(yield* Caller)) {",
		);
		const before = tree(dir);
		addService(dir, {
			module: "Order",
			name: "refund",
			access: "role:billingManager",
		});
		const after = tree(dir);
		expect(after[ROLES]).toBe(before[ROLES]);
		expect(after[RULE]).toBe(before[RULE]);
	});

	test("a role named for words a later command writes into the module's rule.ts: before it or after it, every name there declared once", () => {
		const declared = (dir: string) =>
			[...read(dir, RULE).matchAll(/^export const (\w+)/gm)].map(
				(match) => match[1],
			);
		const first = project();
		addService(first, {
			module: "Order",
			name: "peek",
			access: "role:addNote",
		});
		addTable(first, { module: "Order", name: "note" });
		const later = project();
		addTable(later, { module: "Order", name: "note" });
		addService(later, {
			module: "Order",
			name: "peek",
			access: "role:addNote",
		});
		for (const dir of [first, later]) {
			const names = declared(dir);
			expect(names).toEqual([...new Set(names)]);
			expect(names).toEqual(
				expect.arrayContaining([
					"holdsAddNote",
					"HOLDS_ADD_NOTE_REFUSED",
					"mayAddNote",
					"ADD_NOTE_REFUSED",
				]),
			);
		}
	});

	test("refused, nothing written: no psytogen.ts, a module not added, a role without auth, a bad name, a role in a module with no rule", () => {
		const bare = mkdtempSync(join(tmpdir(), "psytogen-add-service-"));
		made.push(bare);
		expect(() => addService(bare, { module: "Order", name: "lookup" })).toThrow(
			"add service needs backend/psytogen.ts",
		);
		const dir = project();
		const before = tree(dir);
		expect(() =>
			addService(dir, { module: "Billing", name: "lookup" }),
		).toThrow('the module "Billing" is not in this project');
		expect(() => addService(dir, { module: "Order", name: "new" })).toThrow(
			"is refused",
		);
		expect(() =>
			addService(dir, {
				module: "Order",
				name: "peek",
				access: "role:createRefused",
			}),
		).toThrow("CREATE_REFUSED, is a rule's words");
		expect(tree(dir)).toEqual(before);
		rmSync(join(dir, "backend/src/modules/Order/rule.ts"));
		const withoutRule = tree(dir);
		expect(() =>
			addService(dir, { module: "Order", name: "peek", access: "role:admin" }),
		).toThrow("it has no backend/src/modules/Order/rule.ts");
		expect(tree(dir)).toEqual(withoutRule);
		const open = project(false);
		const was = tree(open);
		expect(() =>
			addService(open, {
				module: "Order",
				name: "purge",
				access: "role:admin",
			}),
		).toThrow("needs auth");
		expect(tree(open)).toEqual(was);
	});
});
