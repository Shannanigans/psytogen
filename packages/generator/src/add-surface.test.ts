import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addCommand, commandBullet } from "./add-command.js";
import { addEntity } from "./add-entity.js";
import { addModule } from "./add-module.js";
import { addProvisioning } from "./add-provisioning.js";
import { addService } from "./add-service.js";
import {
	type AddSurfaceOptions,
	addSurface,
	agentToolLines,
	procedureLines,
	surfaceNameProblem,
	surfaceOptionsProblem,
} from "./add-surface.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";
import { roleNameProblem } from "./roles.js";
import { templateDirectory } from "./templates.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURES = new URL("../fixtures/add-surface/", import.meta.url);

const OPEN = ["$", "{"].join("");

type Step = {
	surface: string;
	options: Omit<AddSurfaceOptions, "module" | "name">;
	written: string[];
	skipped: string[];
	dependencies?: string[];
	insertions: {
		file: string;
		anchor: string;
		lines: string[];
		outcome: string;
	}[];
};

const EXPECTED = JSON.parse(
	readFileSync(new URL("expected.json", FIXTURES), "utf8"),
) as { auth: Step[]; noAuth: Step[]; mcp: Step[]; mcpNoAuth: Step[] };

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, read(dir, path)]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

function project(auth = true): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-surface-"));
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

function optionsOf(step: Step): AddSurfaceOptions {
	const [module, name] = step.surface.split(".") as [string, string];
	return { module, name, ...step.options };
}

for (const [label, auth, steps, fixture] of [
	["with auth", true, EXPECTED.auth, "auth"],
	["without auth", false, EXPECTED.noAuth, "no-auth"],
	["with auth, two tools", true, EXPECTED.mcp, "mcp"],
	["without auth, a tool", false, EXPECTED.mcpNoAuth, "mcp-no-auth"],
] as const) {
	describe(`addSurface ${label}: the hand-written steps`, () => {
		test("each surface writes exactly its files and makes exactly its insertions, in order", () => {
			const dir = project(auth);
			for (const step of steps) {
				const result = addSurface(dir, optionsOf(step));
				expect(result, step.surface).toEqual({
					written: step.written,
					skipped: step.skipped,
					insertions: step.insertions,
					...(step.dependencies === undefined
						? {}
						: { dependencies: step.dependencies }),
				});
			}
		});

		test(`the files they leave are byte-equal to fixtures/add-surface/${fixture}/`, () => {
			const dir = project(auth);
			for (const step of steps) addSurface(dir, optionsOf(step));
			const expected = fixtureTree(fileURLOf(fixture), dir);
			expect(Object.keys(expected).length).toBeGreaterThan(0);
			for (const [path, text] of Object.entries(expected)) {
				expect(read(dir, path), path).toBe(text);
			}
		});

		test("a second run of each surface writes nothing, inserts nothing, changes no byte", () => {
			const dir = project(auth);
			for (const step of steps) addSurface(dir, optionsOf(step));
			const before = tree(dir);
			for (const step of steps) {
				const result = addSurface(dir, optionsOf(step));
				expect(result.written, step.surface).toEqual([]);
				expect(
					result.insertions.map((i) => i.outcome),
					step.surface,
				).toEqual(step.insertions.map(() => "present"));
			}
			expect(tree(dir)).toEqual(before);
		});
	});
}

function fileURLOf(fixture: string): string {
	const path = new URL(`${fixture}/`, FIXTURES).pathname;
	expect(statSync(path).isDirectory()).toBe(true);
	return path;
}

describe("access", () => {
	test("with auth the default is signed-in: the builder protectedProcedure, no access declared", () => {
		const dir = project();
		const result = addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "trpc",
		});
		expect(result.insertions[0]?.lines).toEqual(["protectedProcedure,"]);
		expect(read(dir, "backend/src/modules/Order/router.ts")).toContain(
			"\tget: protectedProcedure.input(orderGet.input).query(serve(orderGet)),\n",
		);
		expect(read(dir, "backend/src/modules/Order/surfaces.ts")).not.toContain(
			"access:",
		);
	});

	test("without auth the default is anyone: the builder publicProcedure, no access declared", () => {
		const dir = project(false);
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		expect(read(dir, "backend/src/modules/Order/router.ts")).toContain(
			"\tfind: publicProcedure.input(orderFind.input).query(serve(orderFind)),\n",
		);
		expect(read(dir, "backend/src/modules/Order/surfaces.ts")).not.toContain(
			"access:",
		);
	});

	test("--access role:admin on trpc: the role's name present, its rule inserted in the module's rule.ts; the procedure the session's builder; the service it writes asks the rule; backend/psytogen.ts and trpc.ts byte-equal", () => {
		const dir = project();
		const before = read(dir, "backend/psytogen.ts");
		const trpc = read(dir, "backend/src/providers/procedures/trpc.ts");
		const result = addSurface(dir, {
			module: "Order",
			name: "remove",
			binding: "trpc",
			kind: "mutation",
			access: "role:admin",
		});
		expect(
			result.insertions.slice(0, 6).map((i) => [i.file, i.anchor, i.outcome]),
		).toEqual([
			["backend/src/providers/procedures/roles.ts", "roles", "present"],
			["backend/src/providers/procedures/roles.ts", "role-list", "present"],
			["backend/src/modules/Order/rule.ts", "imports", "inserted"],
			["backend/src/modules/Order/rule.ts", "rule-imports", "inserted"],
			["backend/src/modules/Order/rule.ts", "rule-imports", "present"],
			["backend/src/modules/Order/rule.ts", "rules", "inserted"],
		]);
		expect(read(dir, "backend/src/modules/Order/router.ts")).toContain(
			"\tremove: protectedProcedure\n\t\t.input(orderRemove.input)\n\t\t.mutation(serve(orderRemove)),\n",
		);
		const service = read(dir, "backend/src/modules/Order/services/remove.ts");
		expect(service).toContain(
			'import { HOLDS_ADMIN_REFUSED, holdsAdmin } from "../rule.ts";\n',
		);
		expect(service).toContain("if (!holdsAdmin(yield* Caller)) {\n");
		expect(read(dir, "backend/psytogen.ts")).toBe(before);
		expect(read(dir, "backend/src/providers/procedures/trpc.ts")).toBe(trpc);
		expect(result.insertions.map((i) => i.file)).not.toContain(
			"backend/psytogen.ts",
		);
	});

	test("a role's first use, --access role:billingManager: its name in roles.ts and its rule and its import in the module's rule.ts, each once; the service asks the rule", () => {
		const dir = project();
		const result = addSurface(dir, {
			module: "Order",
			name: "bill",
			binding: "trpc",
			access: "role:billingManager",
		});
		expect(
			result.insertions.slice(0, 3).map((i) => [i.file, i.lines, i.outcome]),
		).toEqual([
			[
				"backend/src/providers/procedures/roles.ts",
				['export const BILLING_MANAGER = "billingManager";'],
				"inserted",
			],
			[
				"backend/src/providers/procedures/roles.ts",
				["BILLING_MANAGER,"],
				"inserted",
			],
			[
				"backend/src/modules/Order/rule.ts",
				[
					"import {",
					"\tBILLING_MANAGER,",
					"\t// psytogen:role-imports",
					'} from "../../providers/procedures/roles.ts";',
				],
				"inserted",
			],
		]);
		expect(read(dir, "backend/src/modules/Order/rule.ts")).toContain(
			'import {\n\tBILLING_MANAGER,\n\t// psytogen:role-imports\n} from "../../providers/procedures/roles.ts";\n',
		);
		expect(read(dir, "backend/src/modules/Order/services/bill.ts")).toContain(
			"if (!holdsBillingManager(yield* Caller)) {\n",
		);
	});

	test("--access role:<r> with --offers, on trpc, http and mcp: refused naming the service's rule, nothing written", () => {
		const dir = project();
		addService(dir, { module: "Order", name: "list" });
		const before = tree(dir);
		for (const binding of ["trpc", "http", "mcp"] as const) {
			expect(() =>
				addSurface(dir, {
					module: "Order",
					name: "listAdmin",
					binding,
					offers: "list",
					access: "role:admin",
					...(binding === "http" ? { method: "get" } : {}),
				}),
			).toThrow(
				"--access role:admin with --offers is refused: a role is asked in the service's rule, never at a surface's gate",
			);
		}
		expect(tree(dir)).toEqual(before);
	});

	test("--access role:<r> naming no service, where its own service is already there and asks no holds<Role>, on trpc, http and mcp: refused, nothing written; one that asks it is offered", () => {
		const dir = project();
		addService(dir, { module: "Order", name: "peek" });
		addService(dir, { module: "Order", name: "audit", access: "role:auditor" });
		const before = tree(dir);
		for (const binding of ["trpc", "http", "mcp"] as const) {
			for (const access of ["role:admin", "role:auditor"]) {
				expect(() =>
					addSurface(dir, {
						module: "Order",
						name: "peek",
						binding,
						access,
						...(binding === "trpc" ? { kind: "query" } : {}),
						...(binding === "http" ? { method: "get" } : {}),
					}),
				).toThrow(
					`--access ${access} on Order.peek, a service already there that asks no ${access === "role:admin" ? "holdsAdmin" : "holdsAuditor"}`,
				);
			}
			expect(() =>
				addSurface(dir, {
					module: "Order",
					name: "audit",
					binding,
					access: "role:admin",
					...(binding === "trpc" ? { kind: "query" } : {}),
					...(binding === "http" ? { method: "get" } : {}),
				}),
			).toThrow("a service already there that asks no holdsAdmin");
		}
		expect(tree(dir)).toEqual(before);
		addSurface(dir, {
			module: "Order",
			name: "audit",
			binding: "trpc",
			kind: "query",
			access: "role:auditor",
		});
		expect(read(dir, "backend/src/modules/Order/router.ts")).toContain(
			"\taudit: protectedProcedure.input(orderAudit.input).query(serve(orderAudit)),\n",
		);
	});

	for (const access of ["signed-in", "role:admin"]) {
		for (const binding of ["trpc", "http"]) {
			test(`without auth, ${binding} --access ${access}: refused naming --no-auth, nothing written`, () => {
				const dir = project(false);
				const before = tree(dir);
				expect(() =>
					addSurface(dir, {
						module: "Order",
						name: "get",
						binding,
						access,
						...(binding === "http" ? { method: "get" } : {}),
					}),
				).toThrow("--no-auth");
				expect(tree(dir)).toEqual(before);
			});
		}
	}

	test("without auth, mcp --access role:admin: refused naming --no-auth, nothing written", () => {
		const dir = project(false);
		const before = tree(dir);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "get",
				binding: "mcp",
				access: "role:admin",
			}),
		).toThrow(
			"--access role:admin needs auth: this project was written with --no-auth (no backend/src/modules/Auth/hooks.ts), so an MCP tool names no role",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a role at an HTTP route: its name, then its rule, then the session's hook at the route, which names no role", () => {
		const dir = project();
		const result = addSurface(dir, {
			module: "Order",
			name: "purge",
			binding: "http",
			method: "post",
			access: "role:admin",
		});
		expect(result.insertions.slice(0, 2).map((i) => i.lines)).toEqual([
			['export const ADMIN = "admin";'],
			["ADMIN,"],
		]);
		const routes = read(dir, "backend/src/modules/Order/routes.ts");
		expect(routes).toContain(
			'import {\n\trequireSession,\n\t// psytogen:hook-imports\n} from "../Auth/hooks.ts";\n',
		);
		expect(routes).not.toContain("roles.ts");
		expect(routes).toContain("\t\tonRequest: [requireSession],\n");
		expect(routes).toContain("\t\thandler: handle(orderPurge),\n");
	});
});

describe("the by-hand lines: an anchor absent (the anchor rule)", () => {
	test("a router.ts written before builder-imports existed: refused, naming the marker, nothing written", () => {
		const dir = project();
		const path = "backend/src/modules/Order/router.ts";
		writeFileSync(
			join(dir, ...path.split("/")),
			'import { router } from "../../providers/procedures/trpc.ts";\n// psytogen:imports\n\nexport const moduleRouter = router({\n\t// psytogen:procedures\n});\n',
		);
		const before = tree(dir);
		expect(() =>
			addSurface(dir, { module: "Order", name: "get", binding: "trpc" }),
		).toThrow(
			"add surface is refused, nothing written: backend/src/modules/Order/router.ts holds no single // psytogen:builder-imports",
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a router.ts without // psytogen:procedures, or holding it twice: refused, nothing written, no declaration and no test", () => {
		for (const times of [0, 2]) {
			const dir = project();
			const path = join(dir, "backend", "src", "modules", "Order", "router.ts");
			const text = readFileSync(path, "utf8");
			const mark = "\t// psytogen:procedures\n";
			writeFileSync(path, text.replace(mark, mark.repeat(times)));
			const before = tree(dir);
			expect(
				() =>
					addSurface(dir, { module: "Order", name: "list", binding: "trpc" }),
				`${times}`,
			).toThrow(
				"add surface is refused, nothing written: backend/src/modules/Order/router.ts holds no single // psytogen:procedures",
			);
			expect(tree(dir), `${times}`).toEqual(before);
		}
	});

	test("an app.ts without its two anchors: refused, naming both, every file byte-equal", () => {
		const dir = project();
		const path = join(dir, "backend", "src", "wiring", "server", "app.ts");
		const text = readFileSync(path, "utf8")
			.replace("// psytogen:route-imports\n", "")
			.replace("\t// psytogen:routes\n", "");
		writeFileSync(path, text);
		const before = tree(dir);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "status",
				binding: "http",
				method: "get",
			}),
		).toThrow(
			"add surface is refused, nothing written: backend/src/wiring/server/app.ts holds no single // psytogen:route-imports; backend/src/wiring/server/app.ts holds no single // psytogen:routes",
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("an MCP tool", () => {
	const TOOLS = "backend/src/wiring/mcp/tools.ts";
	const SURFACES = "backend/src/modules/Order/surfaces.ts";
	const MCP_SURFACES = "backend/src/wiring/mcp/surfaces.ts";
	const tool = { module: "Order", name: "getTool", binding: "mcp" };

	test("--offers naming no service of the module, beside one that is there: refused, naming the service and add service, nothing written; a project without the offers refused on trpc, http and mcp, naming the file, nothing written", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const before = tree(dir);
		expect(() => addSurface(dir, { ...tool, offers: "gett" })).toThrow(
			"--offers gett names no service of Order: no backend/src/modules/Order/services/gett.ts (add it with psytogen add service Order.gett)",
		);
		expect(tree(dir)).toEqual(before);
		rmSync(join(dir, "backend/src/providers/offers/offers.ts"));
		const without = tree(dir);
		for (const binding of [
			{ binding: "trpc" },
			{ binding: "http", method: "get" },
			{ binding: "mcp" },
		]) {
			expect(() =>
				addSurface(dir, { module: "Order", name: "list", ...binding }),
			).toThrow(
				"add surface is refused, nothing written: backend/src/providers/offers/offers.ts is absent, the offers every surface runs its service through, as psytogen new writes it",
			);
			expect(tree(dir)).toEqual(without);
		}
	});

	test("a tool naming no service writes one of its own name and offers it", () => {
		const dir = project();
		const result = addSurface(dir, { ...tool, name: "lookup" });
		expect(result.written).toContain(
			"backend/src/modules/Order/services/lookup.ts",
		);
		expect(read(dir, TOOLS)).toContain(
			'	tool({ name: "order_lookup", service: orderLookup, approval: true }),\n',
		);
		expect(read(dir, TOOLS)).toContain(
			'import { lookup as orderLookup } from "../../modules/Order/services/lookup.ts";\n',
		);
	});

	test("the tool declares no access and no wraps: the map reads its access from its endpoint, and a role the service needs is the service's own", () => {
		const dir = project();
		addSurface(dir, {
			module: "Order",
			name: "remove",
			binding: "trpc",
			kind: "mutation",
			access: "role:admin",
		});
		addSurface(dir, { ...tool, name: "removeTool", offers: "remove" });
		expect(read(dir, MCP_SURFACES)).toContain(
			'export const order_removeToolTool = defineSurface({\n\tname: "order_removeTool",\n\tmodule: "Mcp",\n});\n',
		);
		expect(read(dir, MCP_SURFACES)).not.toContain("access:");
		expect(read(dir, TOOLS)).not.toContain("role:");
		expect(read(dir, SURFACES)).not.toContain("removeTool");
		expect(read(dir, "backend/src/modules/Order/services/remove.ts")).toContain(
			"if (!holdsAdmin(yield* Caller)) {\n",
		);
	});

	test("--access role:admin on a tool naming no service: the service it writes asks the role in the module's rule; the tool's line names its service and its approval alone", () => {
		const dir = project();
		addSurface(dir, { ...tool, name: "purge", access: "role:admin" });
		expect(read(dir, "backend/src/modules/Order/services/purge.ts")).toContain(
			"if (!holdsAdmin(yield* Caller)) {\n",
		);
		expect(read(dir, TOOLS)).toContain(
			'\ttool({ name: "order_purge", service: orderPurge, approval: true }),\n',
		);
		expect(read(dir, TOOLS)).not.toContain("roles.ts");
	});

	test("two modules' services of one name, each offered as a tool: each imported under its module's key", () => {
		const dir = project();
		addModule(dir, { name: "Customer" });
		addEntity(dir, { name: "Customer" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		addSurface(dir, { module: "Customer", name: "find", binding: "trpc" });
		addSurface(dir, { ...tool, name: "findTool", offers: "find" });
		const result = addSurface(dir, {
			...tool,
			module: "Customer",
			name: "findTool",
			offers: "find",
		});
		const declared = result.insertions.find(
			(i) =>
				i.file === "backend/src/wiring/mcp/surfaces.ts" &&
				i.anchor === "surfaces" &&
				i.outcome === "inserted",
		);
		expect(declared?.lines).toContain('\tname: "customer_findTool",');
		expect(declared?.lines).toContain('\tmodule: "Mcp",');
		const tools = read(dir, TOOLS);
		expect(tools).toContain(
			'import { find as customerFind } from "../../modules/Customer/services/find.ts";\n',
		);
		expect(tools).toContain(
			'import { find as orderFind } from "../../modules/Order/services/find.ts";\n',
		);
		expect(tools).toContain(
			'\ttool({ name: "order_findTool", service: orderFind, approval: true }),\n\ttool({ name: "customer_findTool", service: customerFind, approval: true }),\n',
		);
	});

	test("a tool name in tools.ts without its declaration: refused (a duplicate tool), nothing written", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { ...tool, offers: "get" });
		const path = join(dir, ...MCP_SURFACES.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				"export const order_getToolTool",
				"export const otherTool",
			),
		);
		const before = tree(dir);
		expect(() => addSurface(dir, { ...tool, offers: "get" })).toThrow(
			'"order_getTool"',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("the tool's package is written into backend/package.json at its pin, and left alone once the package lists it, at any version", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const manifest = join(dir, "backend", "package.json");
		expect(addSurface(dir, { ...tool, offers: "get" }).dependencies).toEqual([
			"@modelcontextprotocol/server@2.3.1",
		]);
		const json = JSON.parse(readFileSync(manifest, "utf8"));
		expect(json.dependencies["@modelcontextprotocol/server"]).toBe("2.3.1");
		json.dependencies["@modelcontextprotocol/server"] = "2.0.0";
		writeFileSync(manifest, `${JSON.stringify(json, null, "\t")}\n`);
		const before = readFileSync(manifest, "utf8");
		addSurface(dir, { module: "Order", name: "list", binding: "trpc" });
		const again = addSurface(dir, {
			...tool,
			name: "find",
			offers: "list",
		});
		expect(again).not.toHaveProperty("dependencies");
		expect(readFileSync(manifest, "utf8")).toBe(before);
	});

	test("a psytogen.ts without its module paths' anchor: refused naming it, no server, no tool and no dependency written; its settings' anchor is none of the tool's", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const path = join(dir, "backend", "psytogen.ts");
		const text = readFileSync(path, "utf8")
			.replace("\t// psytogen:modulePaths\n", "")
			.replace("\t// psytogen:settings\n", "");
		writeFileSync(path, text);
		const before = tree(dir);
		expect(() => addSurface(dir, { ...tool, offers: "get" })).toThrow(
			new Error(
				"add surface is refused, nothing written: backend/psytogen.ts holds no single // psytogen:modulePaths",
			),
		);
		expect(tree(dir)).toEqual(before);
		expect(existsSync(join(dir, ...TOOLS.split("/")))).toBe(false);
	});

	test("the first tool writes the module Mcp: its path at the module paths, nothing in the settings (the map reads the tools from the file mcp.ts imports them from), nothing in unmanaged; a second tool inserts nothing again", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		const settings = (text: string) =>
			text.slice(text.indexOf("export const settings"), text.indexOf("};"));
		const held = settings(read(dir, "backend/psytogen.ts"));
		const first = addSurface(dir, { ...tool, offers: "get" });
		const declaration = read(dir, "backend/psytogen.ts");
		expect(declaration).toContain(
			'\t"backend/src/wiring/mcp",\n\t// psytogen:modulePaths\n',
		);
		expect(declaration).not.toContain("mcpTools");
		expect(settings(declaration)).toBe(held);
		expect(first.insertions.map((i) => i.anchor)).not.toContain("settings");
		expect(declaration).toContain(
			"export const unmanaged = {\n\tmodules: [\n\t\t// psytogen:unmanaged\n\t],\n\tfiles: [],\n};\n",
		);
		addSurface(dir, { ...tool, name: "findTool", offers: "find" });
		expect(read(dir, "backend/psytogen.ts")).toBe(declaration);
	});
});

describe("the briefing's MCP bullet", () => {
	const MCP_BULLET = (EXPECTED.mcp
		.flatMap((step) => step.insertions)
		.find((i) => i.anchor === "runtime")?.lines ?? []) as string[];
	const tool = { module: "Order", binding: "mcp" } as const;

	test("the fixture's bullet names the provider's directory and its route, says the endpoint needs a session, that a client that is not a browser sends a key from `pnpm command auth.issueKey` as its bearer, and ends with the Detail: line naming the topic project-mcp", () => {
		const text = MCP_BULLET.join("\n");
		expect(text).toContain("`backend/src/wiring/mcp/`");
		expect(text).toContain("`POST /mcp`");
		expect(text).toContain("The endpoint needs a\n  session");
		expect(text).toContain("`Authorization: Bearer <key>`");
		expect(text).not.toContain("pnpm --filter");
		const words = MCP_BULLET.map((line) => line.replace(/^ {2}/, "")).join(" ");
		expect(words).toContain(
			'a key from `pnpm command auth.issueKey --as <user id> \'{"user":"<user id>",',
		);
		expect(words).not.toContain("set-auth-token");
		expect(MCP_BULLET.at(-1)).toBe(
			"  Detail: `pnpm psytogen project-mcp --help`.",
		);
	});

	test("after the provider's first write the briefing holds it once, directly above the anchor; a second tool adds no second", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		const before = read(dir, "CLAUDE.md");
		addSurface(dir, { ...tool, name: "getTool", offers: "get" });
		const once = read(dir, "CLAUDE.md");
		expect(once).toContain(
			`${MCP_BULLET.join("\n")}\n<!-- psytogen:runtime -->\n`,
		);
		expect(
			once
				.replace(`${MCP_BULLET.join("\n")}\n`, "")
				.replace(`${commandBullet().join("\n")}\n`, ""),
		).toBe(before);
		addSurface(dir, { ...tool, name: "findTool", offers: "find" });
		expect(read(dir, "CLAUDE.md")).toBe(once);
	});

	test("once backend/package.json lists the package, a second tool still finds the bullet present", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		addSurface(dir, { ...tool, name: "getTool", offers: "get" });
		const manifest = join(dir, "backend", "package.json");
		const json = JSON.parse(readFileSync(manifest, "utf8"));
		json.dependencies["@modelcontextprotocol/server"] = "2.3.1";
		writeFileSync(manifest, JSON.stringify(json));
		const once = read(dir, "CLAUDE.md");
		const again = addSurface(dir, {
			...tool,
			name: "findTool",
			offers: "find",
		});
		expect(again).not.toHaveProperty("dependency");
		expect(again.insertions.find((i) => i.anchor === "runtime")).toEqual({
			file: "CLAUDE.md",
			anchor: "runtime",
			lines: MCP_BULLET,
			outcome: "present",
		});
		expect(read(dir, "CLAUDE.md")).toBe(once);
	});

	test("a briefing holding the bullet's earlier words is left with the new bullet, once, where the earlier one stood", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		addSurface(dir, { ...tool, name: "getTool", offers: "get" });
		const once = read(dir, "CLAUDE.md");
		const earlier = [
			"- MCP: the provider in `backend/src/providers/mcp/` serves every tool in its `tools.ts` on",
			"  `POST /mcp`; each tool calls its tRPC procedure as the request's caller. The endpoint needs a",
			"  session: a client that is not a browser sends `Authorization: Bearer <token>`, the token",
			"  sign-in returns.",
			"  Detail: `pnpm psytogen project-mcp --help`.",
		];
		const rewritten = once.replace(MCP_BULLET.join("\n"), earlier.join("\n"));
		expect(rewritten).not.toBe(once);
		writeFileSync(join(dir, "CLAUDE.md"), rewritten);
		const again = addSurface(dir, {
			...tool,
			name: "findTool",
			offers: "find",
		});
		expect(again.insertions.find((i) => i.anchor === "runtime")).toEqual({
			file: "CLAUDE.md",
			anchor: "runtime",
			lines: MCP_BULLET,
			outcome: "replaced",
		});
		expect(read(dir, "CLAUDE.md")).toBe(once);
	});

	test("a briefing at AGENTS.md is found; with none in the table the bullet is absent and nothing is created", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const claude = read(dir, "CLAUDE.md");
		rmSync(join(dir, "CLAUDE.md"));
		writeFileSync(join(dir, "AGENTS.md"), claude);
		const found = addSurface(dir, {
			...tool,
			name: "getTool",
			offers: "get",
		});
		expect(found.insertions.find((i) => i.anchor === "runtime")).toMatchObject({
			file: "AGENTS.md",
			outcome: "inserted",
		});
		const bare = project();
		addSurface(bare, { module: "Order", name: "get", binding: "trpc" });
		rmSync(join(bare, "CLAUDE.md"));
		const absent = addSurface(bare, {
			...tool,
			name: "getTool",
			offers: "get",
		});
		expect(absent.insertions.find((i) => i.anchor === "runtime")).toEqual({
			file: "CLAUDE.md",
			anchor: "runtime",
			lines: MCP_BULLET,
			outcome: "absent",
		});
		expect(readdirSync(bare)).not.toContain("CLAUDE.md");
	});
});

describe("refused, before anything is written", () => {
	const base = { module: "Order", name: "get", binding: "trpc" };
	const cases: [string, Partial<AddSurfaceOptions>, string][] = [
		["a module never added", { module: "Customer" }, "Customer"],
		["a bad module name", { module: "order" }, "module name"],
		["an upper-case surface name", { name: "Get" }, "surface name"],
		["a surface name with a hyphen", { name: "get-all" }, "surface name"],
		["then", { name: "then" }, "tRPC"],
		["call", { name: "call" }, "tRPC"],
		["apply", { name: "apply" }, "tRPC"],
		["a name of 33 characters", { name: `a${"b".repeat(32)}` }, "32"],
		["a binding of none", { binding: "grpc" }, "--binding"],
		[
			"mcp with --access signed-in: a tool's access is its endpoint's but for a role",
			{ binding: "mcp", offers: "get", access: "signed-in" },
			'--access on --binding mcp takes role:<name> alone, got "signed-in": a tool with no role has its endpoint\'s access, a session with auth',
		],
		[
			"mcp with --access anyone",
			{ binding: "mcp", offers: "get", access: "anyone" },
			"--access on --binding mcp takes role:<name> alone",
		],
		[
			"mcp with a role upper-case",
			{ binding: "mcp", access: "role:Admin" },
			"role name",
		],
		[
			"agent with --access: its tool runs for the conversation's starter",
			{ binding: "agent", flow: "Order.triage", access: "role:admin" },
			"--access does not apply to --binding agent",
		],
		[
			"command with --access: a command runs as the user --as names",
			{ binding: "command", access: "role:admin" },
			"--access does not apply to --binding command",
		],
		[
			"command named index, its module's registry",
			{ binding: "command", name: "index" },
			'the command name "index" is refused',
		],
		[
			"agent without --flow",
			{ binding: "agent" },
			"--binding agent needs --flow <Module>.<agent type>",
		],
		[
			"agent naming its agent type without its module",
			{ binding: "agent", flow: "triage" },
			'--flow takes the agent type as <Module>.<agent type>, got "triage"',
		],
		[
			"agent offering another name",
			{ binding: "agent", flow: "Order.triage", offers: "find" },
			"--binding agent offers the service by its own name: give the surface the service's name, Order.find",
		],
		[
			"agent on an agent type not added",
			{ binding: "agent", flow: "Support.triage" },
			"--flow Support.triage names no agent type: no backend/src/modules/Support/flows/triage.tools.ts (add it with psytogen add agent-type Support.triage)",
		],
		[
			"--offers with a quote",
			{ binding: "mcp", offers: 'g"et' },
			"service name",
		],
		[
			"--offers naming a word JavaScript reserves",
			{ binding: "trpc", offers: "delete" },
			'the service name "delete" is refused',
		],
		[
			"--offers naming no service",
			{ binding: "mcp", offers: "get" },
			"--offers get names no service of Order: no backend/src/modules/Order/services/get.ts (add it with psytogen add service Order.get)",
		],
		[
			"--flow on trpc",
			{ flow: "triage" },
			"--flow applies to --binding agent only",
		],
		[
			"--kind on mcp",
			{ binding: "mcp", offers: "get", kind: "query" },
			"--kind",
		],
		["a kind of none", { kind: "stream" as "query" }, "--kind"],
		["an access of none", { access: "admin" }, "--access"],
		["a role upper-case", { access: "role:Admin" }, "role name"],
		["a role of 17 characters", { access: `role:a${"b".repeat(16)}` }, "16"],
		["--method on trpc", { method: "get" }, "--method"],
		["--path on trpc", { path: "/x" }, "--path"],
		[
			"--kind on http",
			{ binding: "http", method: "get", kind: "query" },
			"--kind",
		],
		["http without --method", { binding: "http" }, "--method"],
		["http --method head", { binding: "http", method: "head" }, "--method"],
		[
			"http --path without its slash",
			{ binding: "http", method: "get", path: "order" },
			"--path",
		],
		[
			"http --path with a quote",
			{ binding: "http", method: "get", path: '/a"b' },
			"--path",
		],
		[
			"http --path with a backslash",
			{ binding: "http", method: "get", path: "/a\\b" },
			"--path",
		],
		[
			"http --path with a space",
			{ binding: "http", method: "get", path: "/a b" },
			'--path must start with "/" and hold no quote, backtick, backslash, whitespace or "${", got "/a b"',
		],
		[
			"http --path with a tab",
			{ binding: "http", method: "get", path: "/a\tb" },
			"no quote, backtick, backslash, whitespace",
		],
		[
			"http --path with a template's placeholder",
			{ binding: "http", method: "get", path: `/a/${OPEN}b}` },
			`--path must start with "/" and hold no quote, backtick, backslash, whitespace or "${OPEN}", got "/a/${OPEN}b}"`,
		],
		[
			"http --path with a backtick",
			{ binding: "http", method: "get", path: "/a/`b`" },
			"no quote, backtick, backslash, whitespace",
		],
		[
			"http --method of none, named as given",
			{ binding: "http", method: "HEAD" },
			'--method must be one of get, post, put, patch, delete, got "HEAD"',
		],
	];
	for (const [what, change, says] of cases) {
		test(`${what}: refused naming the rule, the tree byte-equal`, () => {
			const dir = project();
			const before = tree(dir);
			expect(() =>
				addSurface(dir, { ...base, ...change } as AddSurfaceOptions),
			).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("a name declared on another binding, added as http: refused naming the binding, the tree byte-equal", () => {
		const dir = project();
		addSurface(dir, base as AddSurfaceOptions);
		const before = tree(dir);
		expect(() =>
			addSurface(dir, {
				...base,
				binding: "http",
				method: "get",
			} as AddSurfaceOptions),
		).toThrow(
			'the surface name "get" is refused: Order declares it with binding trpc',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a name declared on the same binding, added again: present, nothing written", () => {
		const dir = project();
		addSurface(dir, {
			module: "Order",
			name: "status",
			binding: "http",
			method: "get",
		});
		const before = tree(dir);
		const again = addSurface(dir, {
			module: "Order",
			name: "status",
			binding: "http",
			method: "get",
		});
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
	});

	test("a router key line taken by hand, without its declaration: refused (TS1117)", () => {
		const dir = project();
		const path = join(dir, "backend/src/modules/Order/router.ts");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				"\t// psytogen:procedures\n",
				"\tget: 1 as never,\n\t// psytogen:procedures\n",
			),
		);
		const before = tree(dir);
		expect(() => addSurface(dir, base as AddSurfaceOptions)).toThrow('"get"');
		expect(tree(dir)).toEqual(before);
	});

	test("the names allowed: 32 characters, digits, upper case after the first", () => {
		for (const name of ["get", "a1", "getAll", `a${"B".repeat(31)}`]) {
			expect(surfaceNameProblem(name), name).toBeUndefined();
		}
		for (const role of ["admin", "a1", `a${"b".repeat(15)}`]) {
			expect(roleNameProblem(role), role).toBeUndefined();
		}
	});

	test("a 32-character name and a 16-character role: written", () => {
		const dir = project();
		const name = `a${"B".repeat(31)}`;
		const role = `r${"o".repeat(15)}`;
		addSurface(dir, {
			module: "Order",
			name,
			binding: "trpc",
			access: `role:${role}`,
		});
		expect(read(dir, "backend/src/modules/Order/surfaces.ts")).toContain(
			`export const ${name}Surface = defineSurface({\n`,
		);
	});

	test("33 characters: refused naming the install where no formatter runs; formatted, a 40-character name on a module of 25 is written, a 17-character role still refused", () => {
		const long = `a${"B".repeat(32)}`;
		expect(surfaceNameProblem(long)).toBe(
			`the surface name "${long}" is longer than 32 characters; run pnpm install first and the name is taken`,
		);
		const dir = project();
		const before = tree(dir);
		expect(() =>
			addSurface(dir, { module: "Order", name: long, binding: "trpc" }),
		).toThrow(new Error(surfaceNameProblem(long)));
		expect(tree(dir)).toEqual(before);
		const module = "AVeryLongModuleNameIndeed";
		addModule(dir, { name: module, formatted: true });
		addEntity(dir, { name: module, formatted: true });
		const name = `a${"B".repeat(39)}`;
		expect(surfaceNameProblem(name, { formatted: true })).toBeUndefined();
		addSurface(dir, {
			module,
			name,
			binding: "trpc",
			formatted: true,
		});
		expect(read(dir, `backend/src/modules/${module}/surfaces.ts`)).toContain(
			`export const ${name}Surface = defineSurface({\n`,
		);
		expect(
			surfaceOptionsProblem({
				module,
				name,
				binding: "trpc",
				access: `role:r${"o".repeat(16)}`,
				formatted: true,
			}),
		).toBe(`the role name "r${"o".repeat(16)}" is longer than 16 characters`);
	});
});

describe("a route is registered once, a procedure is wrapped by one tool, a method is taken in any case", () => {
	const ROUTES = "backend/src/modules/Order/routes.ts";
	const http = (
		module: string,
		name: string,
		method: string,
		path?: string,
	): AddSurfaceOptions => ({
		module,
		name,
		binding: "http",
		method,
		...(path === undefined ? {} : { path }),
	});

	test("a method in upper or mixed case is taken and written upper-cased, as in lower case", () => {
		for (const method of ["GET", "Post", "delete"]) {
			expect(
				surfaceOptionsProblem(http("Order", "a", method)),
				method,
			).toBeUndefined();
		}
		const dir = project();
		addSurface(dir, http("Order", "a", "GET", "/a"));
		addSurface(dir, http("Order", "b", "Post", "/b"));
		expect(read(dir, ROUTES)).toMatch(/\tmethod: "GET",\n\t+url: "\/a",\n/);
		expect(read(dir, ROUTES)).toMatch(/\tmethod: "POST",\n\t+url: "\/b",\n/);
	});

	test("a method and path another module declares, its method given in another case: refused naming the module and its file, the tree byte-equal", () => {
		const dir = project();
		addModule(dir, { name: "Stock" });
		addEntity(dir, { name: "Stock" });
		addSurface(dir, http("Order", "a", "post", "/x"));
		const before = tree(dir);
		expect(() => addSurface(dir, http("Stock", "b", "POST", "/x"))).toThrow(
			new Error(
				"the route POST /x is refused: Order already declares it in backend/src/modules/Order/surfaces.ts",
			),
		);
		expect(tree(dir)).toEqual(before);
		expect(addSurface(dir, http("Stock", "b", "get", "/x")).written).toEqual([
			"backend/src/modules/Stock/routes.test.ts",
			"backend/src/modules/Stock/routes.ts",
			"backend/src/modules/Stock/services/b.ts",
			"backend/src/modules/Stock/surfaces.ts",
		]);
	});

	test("the same module's route under another name, its parameter named otherwise, and the default path: each refused, the tree byte-equal", () => {
		const dir = project();
		addSurface(dir, http("Order", "p1", "get", "/p/:id"));
		addSurface(dir, http("Order", "status", "get"));
		const before = tree(dir);
		expect(() => addSurface(dir, http("Order", "p2", "get", "/p/:x"))).toThrow(
			new Error(
				"the route GET /p/:x is refused: Order already declares it in backend/src/modules/Order/surfaces.ts",
			),
		);
		expect(() =>
			addSurface(dir, http("Order", "other", "get", "/order/status")),
		).toThrow(
			"the route GET /order/status is refused: Order already declares it",
		);
		expect(tree(dir)).toEqual(before);
		addSurface(dir, http("Order", "p3", "get", "/p/:id/items"));
		addSurface(dir, http("Order", "p4", "get", "/p/all"));
	});

	test("the server's own routes: GET /health and /trpc, and /mcp once the MCP provider is written; POST /health is not the server's", () => {
		const dir = project();
		const before = tree(dir);
		for (const [method, path, own] of [
			["get", "/health", "GET /health is in backend/src/wiring/server/app.ts"],
			["post", "/trpc", "/trpc is in backend/src/wiring/server/app.ts"],
			[
				"get",
				"/trpc/order.get",
				"/trpc is in backend/src/wiring/server/app.ts",
			],
		] as const) {
			expect(() => addSurface(dir, http("Order", "a", method, path))).toThrow(
				new Error(
					`the route ${method.toUpperCase()} ${path} is refused: the server's own ${own}`,
				),
			);
		}
		expect(tree(dir)).toEqual(before);
		addSurface(dir, http("Order", "health", "post", "/health"));
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, {
			module: "Order",
			name: "lookup",
			binding: "mcp",
			offers: "get",
		});
		expect(() => addSurface(dir, http("Order", "m", "get", "/mcp"))).toThrow(
			new Error(
				"the route GET /mcp is refused: the server's own /mcp is in backend/src/wiring/mcp/mcp.ts",
			),
		);
	});

	test("the first tool is refused while a module declares POST /mcp, the route the MCP provider it writes registers, nothing written; another method on /mcp is no conflict", () => {
		const dir = project();
		addSurface(dir, http("Order", "hook", "post", "/mcp"));
		addSurface(dir, http("Order", "peek", "get", "/mcp"));
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const before = tree(dir);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "lookup",
				binding: "mcp",
				offers: "get",
			}),
		).toThrow(
			new Error(
				"the tool order_lookup is refused: it writes the MCP provider, whose route is POST /mcp, and Order already declares it in backend/src/modules/Order/surfaces.ts; move that route, then add the tool",
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("under Auth's /api/auth/*: refused with auth on that method, free under another method and without auth", () => {
		const dir = project();
		const before = tree(dir);
		for (const method of ["get", "post"]) {
			expect(() =>
				addSurface(dir, http("Order", "s", method, "/api/auth/session")),
			).toThrow(
				new Error(
					`the route ${method.toUpperCase()} /api/auth/session is refused: Auth already declares it in backend/src/modules/Auth/surfaces.ts`,
				),
			);
		}
		expect(tree(dir)).toEqual(before);
		addSurface(dir, http("Order", "s", "put", "/api/auth/session"));
		const bare = project(false);
		addSurface(bare, http("Order", "s", "get", "/api/auth/session"));
	});

	test("a second tool offering a service another tool offers: written, each tool its own; the first again is present", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "list", binding: "trpc" });
		const lookup = {
			module: "Order",
			name: "lookup",
			binding: "mcp",
			offers: "list",
		};
		addSurface(dir, lookup);
		expect(addSurface(dir, { ...lookup, name: "lookup2" }).written).toEqual([]);
		const tools = read(dir, "backend/src/wiring/mcp/tools.ts");
		expect(tools).toContain(
			'\ttool({ name: "order_lookup", service: orderList, approval: true }),\n\ttool({ name: "order_lookup2", service: orderList, approval: true }),\n',
		);
		const before = tree(dir);
		expect(addSurface(dir, lookup).written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});
});

describe("a tool may take its procedure's name", () => {
	const SURFACES = "backend/src/modules/Order/surfaces.ts";
	const MCP_SURFACES = "backend/src/wiring/mcp/surfaces.ts";
	const TOOLS = "backend/src/wiring/mcp/tools.ts";
	const trpc = (name: string) =>
		({ module: "Order", name, binding: "trpc" }) as const;
	const mcp = (name: string, offers: string) =>
		({ module: "Order", name, binding: "mcp", offers }) as const;

	test("Order.get on mcp offering get, after Order.get on trpc: written as order_getTool in Mcp's surfaces, order_get offering the service the procedure offers", () => {
		const dir = project();
		addSurface(dir, trpc("get"));
		const result = addSurface(dir, mcp("get", "get"));
		expect(result.insertions.map((i) => i.outcome)).not.toContain("present");
		expect(read(dir, MCP_SURFACES)).toContain(
			'export const order_getTool = defineSurface({\n\tname: "order_get",\n\tmodule: "Mcp",\n});\n',
		);
		expect(read(dir, SURFACES)).toContain(
			"export const getSurface = defineSurface({\n",
		);
		expect(read(dir, TOOLS)).toContain(
			'\ttool({ name: "order_get", service: orderGet, approval: true }),\n',
		);
	});

	test("get on trpc after order_getTool exists wrapping order.find: refused naming Mcp and mcp, the tree byte-equal", () => {
		const dir = project();
		addSurface(dir, trpc("find"));
		addSurface(dir, mcp("get", "find"));
		const before = tree(dir);
		expect(() => addSurface(dir, trpc("get"))).toThrow(
			'the surface name "get" is refused: Mcp declares it with binding mcp',
		);
		expect(tree(dir)).toEqual(before);
	});

	test("the rule's order: with getSurface and order_getTool, trpc get again writes nothing, http get is refused naming trpc", () => {
		const dir = project();
		addSurface(dir, trpc("get"));
		addSurface(dir, mcp("get", "get"));
		const before = tree(dir);
		const again = addSurface(dir, trpc("get"));
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "get",
				binding: "http",
				method: "get",
			}),
		).toThrow(
			'the surface name "get" is refused: Order declares it with binding trpc',
		);
		const tool = addSurface(dir, mcp("get", "get"));
		expect(tool.written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});
});

describe("the declaration: name and module alone", () => {
	const SURFACES = "backend/src/modules/Order/surfaces.ts";
	const block = (
		dir: string,
		identifier: string,
		file = SURFACES,
	): string[] => {
		const lines = read(dir, file).split("\n");
		const start = lines.indexOf(`export const ${identifier} = defineSurface({`);
		expect(start, identifier).toBeGreaterThanOrEqual(0);
		return lines.slice(start, lines.indexOf("});", start) + 1);
	};

	test("on each binding, trpc, http open to anyone, http signed-in and mcp, the declaration holds exactly name and module: what it offers, wraps, reads and writes is read from its code, never declared", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, {
			module: "Order",
			name: "status",
			binding: "http",
			method: "get",
			access: "anyone",
		});
		addSurface(dir, {
			module: "Order",
			name: "cancel",
			binding: "http",
			method: "post",
		});
		addSurface(dir, {
			module: "Order",
			name: "lookup",
			binding: "mcp",
			offers: "get",
		});
		expect(block(dir, "getSurface")).toEqual([
			"export const getSurface = defineSurface({",
			'\tname: "order.get",',
			'\tmodule: "Order",',
			"});",
		]);
		expect(block(dir, "statusSurface")).toEqual([
			"export const statusSurface = defineSurface({",
			'\tname: "GET /order/status",',
			'\tmodule: "Order",',
			"});",
		]);
		expect(block(dir, "cancelSurface")).toEqual([
			"export const cancelSurface = defineSurface({",
			'\tname: "POST /order/cancel",',
			'\tmodule: "Order",',
			"});",
		]);
		expect(
			block(dir, "order_lookupTool", "backend/src/wiring/mcp/surfaces.ts"),
		).toEqual([
			"export const order_lookupTool = defineSurface({",
			'\tname: "order_lookup",',
			'\tmodule: "Mcp",',
			"});",
		]);
		const routes = read(dir, "backend/src/modules/Order/routes.ts");
		expect(routes).toContain(
			'\turl: "/order/cancel",\n\t\tonRequest: [requireSession],\n',
		);
		expect(routes).not.toContain('\turl: "/order/status",\n\t\tonRequest');
	});

	for (const field of ["binding", "shape", "access", "writes"]) {
		test(`a declaration in an older form, stating ${field}: refused naming it, nothing written`, () => {
			const dir = project();
			addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
			const path = join(dir, ...SURFACES.split("/"));
			writeFileSync(
				path,
				readFileSync(path, "utf8").replace(
					'\tmodule: "Order",\n',
					`\tmodule: "Order",\n\t${field}: "x",\n`,
				),
			);
			const before = tree(dir);
			expect(() =>
				addSurface(dir, { module: "Order", name: "get", binding: "trpc" }),
			).toThrow(`declares getSurface stating ${field}`);
			expect(tree(dir)).toEqual(before);
		});
	}
});

describe("each declaration found by its key", () => {
	const SURFACES = "backend/src/modules/Order/surfaces.ts";
	test("a declaration the engineer edited (on one line, a comment) and a procedure reformatted: the same surface again writes nothing and loses nothing", () => {
		const dir = project();
		addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "trpc",
			kind: "mutation",
		});
		const path = join(dir, ...SURFACES.split("/"));
		const text = readFileSync(path, "utf8");
		const edited = text.replace(
			/export const getSurface = defineSurface\(\{[^}]*\}\);/,
			'// mine\nexport const getSurface = defineSurface({ name: "order.get", module: "Order" });',
		);
		expect(edited).not.toBe(text);
		writeFileSync(path, edited);
		const router = join(dir, "backend", "src", "modules", "Order", "router.ts");
		writeFileSync(
			router,
			readFileSync(router, "utf8").replace(
				"\tget: protectedProcedure\n",
				"\tget: protectedProcedure // mine\n",
			),
		);
		const before = tree(dir);
		const again = addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "trpc",
			kind: "mutation",
		});
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
	});

	test("a declaration of the surface's identifier naming another thing: refused naming both, the tree byte-equal", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		const path = join(dir, ...SURFACES.split("/"));
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				'\tname: "order.get",\n',
				'\tname: "order.find",\n',
			),
		);
		const before = tree(dir);
		expect(() =>
			addSurface(dir, { module: "Order", name: "get", binding: "trpc" }),
		).toThrow(
			new Error(
				`the surface name "get" is refused: ${SURFACES} declares getSurface with the name "order.find", not "order.get"`,
			),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a route declared under another method or path: refused naming both, the tree byte-equal", () => {
		const dir = project();
		addSurface(dir, {
			module: "Order",
			name: "status",
			binding: "http",
			method: "get",
			access: "anyone",
		});
		const before = tree(dir);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "status",
				binding: "http",
				method: "post",
				access: "anyone",
			}),
		).toThrow(
			new Error(
				`the surface name "status" is refused: ${SURFACES} declares statusSurface with the name "GET /order/status", not "POST /order/status"`,
			),
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("the session reader and Auth's keys, with auth", () => {
	const AUTH = "backend/src/modules/Auth/auth.ts";
	const SESSIONS = "backend/src/modules/Auth/sessions.ts";
	const ROUTE_TESTS = "backend/src/modules/Order/routes.test.ts";
	const tool = (name: string, offers: string): AddSurfaceOptions => ({
		module: "Order",
		name,
		binding: "mcp",
		offers: offers.slice(offers.indexOf(".") + 1),
	});
	const REFUSAL =
		"add surface is refused, nothing written: backend/src/modules/Auth/sessions.ts is absent, and what it writes reads it";

	test("two tools leave auth.ts byte-equal, inserting nothing there and printing nothing to add by hand", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		const text = read(dir, AUTH);
		const first = addSurface(dir, tool("getTool", "order.get"));
		const second = addSurface(dir, tool("findTool", "order.find"));
		for (const result of [first, second]) {
			expect(result.insertions.map((i) => i.file)).not.toContain(AUTH);
			expect(result).not.toHaveProperty("byHand");
		}
		expect(read(dir, AUTH)).toBe(text);
	});

	test("the first MCP tool with auth writes Auth's three key services and the commands offering them; a second writes nothing for them", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		const issueKey = "backend/src/modules/Auth/commands/issueKey.ts";
		const listKeys = "backend/src/modules/Auth/commands/listKeys.ts";
		const revokeKey = "backend/src/modules/Auth/commands/revokeKey.ts";
		const services = ["issueKey", "listKeys", "revokeKey"].map(
			(name) => `backend/src/modules/Auth/services/${name}.ts`,
		);
		for (const path of [issueKey, ...services]) {
			expect(existsSync(join(dir, path))).toBe(false);
		}
		const first = addSurface(dir, tool("getTool", "order.get"));
		expect(first.written).toEqual(expect.arrayContaining(services));
		expect(first.written).toContain(issueKey);
		expect(first.written).toContain(listKeys);
		expect(first.written).toContain(revokeKey);
		expect(read(dir, issueKey)).toContain(
			'import { issueKey as authIssueKey } from "../services/issueKey.ts";',
		);
		expect(read(dir, issueKey)).toContain('name: "auth.issueKey",');
		const before = read(dir, issueKey);
		const second = addSurface(dir, tool("findTool", "order.find"));
		expect(second.written).not.toContain(issueKey);
		expect(second.written).not.toContain(listKeys);
		expect(second.written).not.toContain(revokeKey);
		for (const path of services) expect(second.written).not.toContain(path);
		expect(read(dir, issueKey)).toBe(before);
	});

	test("without auth a tool touches no auth.ts, writes its unit test and no integrated test, and its bullet says nothing of sessions", () => {
		const dir = project(false);
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		const result = addSurface(dir, tool("findTool", "order.find"));
		expect(result.insertions.map((i) => i.file)).not.toContain(AUTH);
		expect(result.written).toEqual([
			"backend/src/wiring/mcp/mcp.test.ts",
			"backend/src/wiring/mcp/mcp.ts",
			"backend/src/wiring/mcp/module.ts",
			"backend/src/wiring/mcp/surfaces.ts",
			"backend/src/wiring/mcp/tools.ts",
		]);
		const bullet = result.insertions.find((i) => i.anchor === "runtime");
		expect(bullet?.lines.join("\n")).not.toContain("Bearer");
	});

	test("a project with auth and no session reader: a tool and a module's first route refused, the tree byte-equal; a procedure, and a route beside a routes.test.ts that is there, written, the route with no cross-origin row", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		rmSync(join(dir, SESSIONS));
		const before = tree(dir);
		expect(() => addSurface(dir, tool("getTool", "order.get"))).toThrow(
			REFUSAL,
		);
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "purge",
				binding: "http",
				method: "post",
			}),
		).toThrow(REFUSAL);
		expect(tree(dir)).toEqual(before);
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		const skeleton = readFileSync(
			join(templateDirectory("surface"), "auth", "routes.test.ts"),
			"utf8",
		);
		writeFileSync(join(dir, ROUTE_TESTS), skeleton);
		const route = addSurface(dir, {
			module: "Order",
			name: "purge",
			binding: "http",
			method: "post",
		});
		const block = route.insertions.find((i) => i.file === ROUTE_TESTS);
		expect(block?.lines.join("\n")).not.toContain("evil");
	});

	test("a project without auth needs no session reader: a tool and a first route are written", () => {
		const dir = project(false);
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		expect(() => addSurface(dir, tool("findTool", "order.find"))).not.toThrow();
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "ping",
				binding: "http",
				method: "post",
			}),
		).not.toThrow();
	});

	test("a hooked route of a method other than GET gains the cross-origin row, 401; a GET and a route open to anyone do not; a long role's row broken as Biome breaks it", () => {
		const dir = project();
		const rows = (name: string, method: string, access?: string) =>
			(
				addSurface(dir, {
					module: "Order",
					name,
					binding: "http",
					method,
					...(access === undefined ? {} : { access }),
				}).insertions.find((i) => i.file === ROUTE_TESTS)?.lines ?? []
			).filter((line) => line.includes("evil.example"));
		expect(rows("drop", "delete")).toEqual([
			'\texpect(await call(sessionWith(null), "http://evil.example")).toBe(401);',
		]);
		expect(rows("status", "get")).toEqual([]);
		expect(rows("ping", "post", "anyone")).toEqual([]);
		expect(rows("purge", "post", "role:admin")).toEqual([
			'\texpect(await call(sessionWith("admin"), "http://evil.example")).toBe(401);',
		]);
		const long = addSurface(dir, {
			module: "Order",
			name: "wipe",
			binding: "http",
			method: "put",
			access: "role:abcdefghijklmnop",
		}).insertions.find((i) => i.file === ROUTE_TESTS)?.lines;
		expect(long?.slice(-4)).toEqual([
			"\texpect(",
			'\t\tawait call(sessionWith("abcdefghijklmnop"), "http://evil.example"),',
			"\t).toBe(401);",
			"});",
		]);
	});
});

describe("a procedure offering a service already there", () => {
	test("a procedure offering a service already there, named by --offers or by the surface's own name, needs --kind: refused without it, naming the service and the kinds, nothing written; written with it; the placeholder the command writes stays a query; a procedure already there writes nothing", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "get", binding: "trpc" });
		expect(read(dir, "backend/src/modules/Order/router.ts")).toContain(
			"\tget: protectedProcedure.input(orderGet.input).query(serve(orderGet)),\n",
		);
		addService(dir, { module: "Order", name: "note" });
		const before = tree(dir);
		const refusal = (service: string) =>
			`--binding trpc offering Order.${service}, a service already there (backend/src/modules/Order/services/${service}.ts), needs --kind: mutation where it writes, query or subscription where it only reads; a GET reaches a query and a subscription, and a link on another site sends the session's cookie with a GET`;
		expect(() =>
			addSurface(dir, {
				module: "Order",
				name: "find",
				binding: "trpc",
				offers: "get",
			}),
		).toThrow(refusal("get"));
		expect(() =>
			addSurface(dir, { module: "Order", name: "note", binding: "trpc" }),
		).toThrow(refusal("note"));
		expect(tree(dir)).toEqual(before);
		const again = addSurface(dir, {
			module: "Order",
			name: "get",
			binding: "trpc",
		});
		expect(again.written).toEqual([]);
		expect(tree(dir)).toEqual(before);
		addSurface(dir, {
			module: "Order",
			name: "note",
			binding: "trpc",
			kind: "mutation",
		});
		expect(read(dir, "backend/src/modules/Order/router.ts")).toContain(
			".mutation(serve(orderNote)),\n",
		);
	});

	test("a surface offering by its own name a service it did not write asks its gate's refusals alone, never the answer of a placeholder of another input: add service then a route, whose placeholder takes no input; the same command again plans the same test, and a procedure over add service's placeholder, the one it writes, still asks its answer", () => {
		const dir = project();
		addSurface(dir, { module: "Order", name: "find", binding: "trpc" });
		addService(dir, { module: "Order", name: "paid" });
		const route = { module: "Order", name: "paid", binding: "http" as const };
		const block = (ran: ReturnType<typeof addSurface>) =>
			ran.insertions.find(
				(i) => i.file === "backend/src/modules/Order/routes.test.ts",
			)?.lines ?? [];
		const first = block(addSurface(dir, { ...route, method: "post" }));
		expect(first.filter((line) => line.includes("toBe("))).toEqual([
			"\texpect(await call(null)).toBe(401);",
			'\texpect(await call(sessionWith(null), "http://evil.example")).toBe(401);',
		]);
		expect(block(addSurface(dir, { ...route, method: "post" }))).toEqual(first);
		addService(dir, { module: "Order", name: "note" });
		const procedure = addSurface(dir, {
			module: "Order",
			name: "note",
			binding: "trpc",
			kind: "mutation",
		}).insertions.find(
			(i) => i.file === "backend/src/modules/Order/router.test.ts",
		);
		expect(procedure?.lines.join("\n")).toContain('id: "one"');
	});
});

test("a procedure whose offer's call passes the line on its own breaks that call as Biome prints it: a flow's follow at the module's and the flow's longest names", () => {
	expect(
		procedureLines(
			"abcdefghijklmnopqrstuvwxyzFollow",
			"protectedProcedure",
			"fulfilmentcentreAbcdefghijklmnopqrstuvwxyzFollow",
			"subscription",
		),
	).toEqual([
		"abcdefghijklmnopqrstuvwxyzFollow: protectedProcedure",
		"\t.input(fulfilmentcentreAbcdefghijklmnopqrstuvwxyzFollow.input)",
		"\t.subscription(",
		"\t\tserveStream(fulfilmentcentreAbcdefghijklmnopqrstuvwxyzFollow),",
		"\t),",
	]);
});

test("the agent line in Biome's three forms, and a read's unmarked", () => {
	expect(agentToolLines("orderStatus")).toEqual([
		"agentTool(orderStatus, roleOf, { approval: true }),",
	]);
	expect(agentToolLines("orderReconcileEveryLedgerEntryOfTheMonth")).toEqual([
		"agentTool(orderReconcileEveryLedgerEntryOfTheMonth, roleOf, {",
		"\tapproval: true,",
		"}),",
	]);
	expect(
		agentToolLines(
			"orderReconcileEveryLedgerEntryOfTheMonthAndYearAndTheDayOfIt",
		),
	).toEqual([
		"agentTool(",
		"\torderReconcileEveryLedgerEntryOfTheMonthAndYearAndTheDayOfIt,",
		"\troleOf,",
		"\t{ approval: true },",
		"),",
	]);
	expect(agentToolLines("orderGet", false)).toEqual([
		"agentTool(orderGet, roleOf),",
	]);
});

describe("Auth's procedures and routes", () => {
	test("Auth takes a procedure and a route as any module does", () => {
		const dir = project();
		addProvisioning(dir);
		const procedure = addSurface(dir, {
			module: "Auth",
			name: "setRole",
			binding: "trpc",
			kind: "mutation",
			offers: "setRole",
		});
		expect(procedure.written).toEqual([
			"backend/src/modules/Auth/router.test.ts",
		]);
		const route = addSurface(dir, {
			module: "Auth",
			name: "changeRole",
			binding: "http",
			method: "post",
			offers: "setRole",
		});
		expect(route.written).toEqual([
			"backend/src/modules/Auth/routes.test.ts",
			"backend/src/modules/Auth/routes.ts",
		]);
		expect(read(dir, "backend/src/modules/Auth/router.ts")).toContain(
			"\tsetRole: protectedProcedure\n",
		);
		expect(read(dir, "backend/src/modules/Auth/routes.ts")).toContain(
			'\turl: "/auth/changeRole",\n',
		);
		expect(read(dir, "backend/src/modules/Auth/surfaces.ts")).toContain(
			'name: "POST /auth/changeRole",',
		);
	});

	test("me is Auth's procedure as add surface writes it", () => {
		const dir = project();
		const before = tree(dir);
		const result = addSurface(dir, {
			module: "Auth",
			name: "me",
			binding: "trpc",
			kind: "query",
			offers: "me",
		});
		expect(result.written).toEqual([]);
		expect(result.insertions.length).toBeGreaterThan(0);
		expect(result.insertions.map((each) => each.outcome)).toEqual(
			result.insertions.map(() => "present"),
		);
		expect(tree(dir)).toEqual(before);
	});
});

test("--binding command writes what addCommand writes: with no --offers a service of its name, which the command offers", () => {
	const [bySurface, byCommand] = [project(), project()];
	const surface = addSurface(bySurface, {
		module: "Order",
		name: "hello",
		binding: "command",
	});
	const { byHand, ...command } = addCommand(byCommand, {
		module: "Order",
		name: "hello",
	});
	expect(byHand).toEqual([]);
	expect(surface).toEqual(command);
	expect(tree(bySurface)).toEqual(tree(byCommand));
	expect(surface.written).toContain(
		"backend/src/modules/Order/services/hello.ts",
	);
	expect(
		read(bySurface, "backend/src/modules/Order/commands/hello.ts"),
	).toContain('import { hello as orderHello } from "../services/hello.ts";');
});
