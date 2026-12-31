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
import {
	addAgent,
	agentBullet,
	agentModels,
	roleLine,
	SIGNED_IN_WARNING,
} from "./add-agent.js";
import { addEntity } from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import { addModule } from "./add-module.js";
import { addReadModel } from "./add-read-model.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-agent");

const NOW = new Date("2026-11-04T12:00:00Z");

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

function project({ auth = true, flow = true } = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-agent-"));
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
	if (flow)
		addFlow(dir, {
			module: "Order",
			name: "fulfil",
			flow: "link:/f",
			runtime: "link:/r",
		});
	return dir;
}

function refusal(dir: string, access?: string): string {
	const before = tree(dir);
	let message: string | undefined;
	try {
		addAgent(dir, access === undefined ? { now: NOW } : { access, now: NOW });
	} catch (error) {
		message = (error as Error).message;
	}
	expect(tree(dir)).toEqual(before);
	if (message === undefined) throw new Error("addAgent did not refuse");
	return message;
}

describe("addAgent", () => {
	test("writes the files of fixtures/add-agent/ byte for byte (its registration, its repository, its rule and its five services among them), the journal's rebuild, the module's service and command rebuild, the commands list and configure, and the project's first command's provider set and root script: written, none skipped, every insertion inserted but the role's name in roles.ts, present (the composition's two in place of the rebuild's import; the journal's offers and the five services' imports; the command's); the models and the bullet once", () => {
		const dir = project();
		const result = addAgent(dir, { now: NOW });
		const fixture = fixtureTree(FIXTURE, dir);
		expect(Object.keys(fixture)).toContain(
			"backend/src/modules/Agent/registration.ts",
		);
		for (const [path, text] of Object.entries(fixture)) {
			expect(read(dir, path), path).toBe(text);
		}
		expect(result.written).toEqual(
			[
				...Object.keys(fixture),
				"backend/src/modules/Agent/commands/configure.test.ts",
				"backend/src/modules/Agent/commands/configure.ts",
				"backend/src/modules/Agent/commands/index.ts",
				"backend/src/modules/Agent/commands/list.test.ts",
				"backend/src/modules/Agent/commands/list.ts",
				"backend/src/modules/Agent/commands/rebuild.test.ts",
				"backend/src/modules/Agent/commands/rebuild.ts",
				"backend/src/modules/Agent/services/rebuild.test.ts",
				"backend/src/modules/Agent/services/rebuild.ts",
				"backend/src/modules/Journal/rebuild.ts",
				"backend/src/providers/command/command.ts",
				"backend/src/providers/command/module.ts",
				"backend/src/wiring/command-runner/commands.test.ts",
				"backend/src/wiring/command-runner/commands.ts",
				"backend/src/wiring/command-runner/main.ts",
				"backend/src/wiring/command-runner/module.ts",
				"package.json",
			].sort(),
		);
		expect(result.skipped).toEqual([]);
		const outcomes = result.insertions.map((each) => [each.file, each.outcome]);
		expect(outcomes.filter(([, outcome]) => outcome === "present")).toEqual([
			["backend/src/providers/procedures/roles.ts", "present"],
			["backend/src/providers/procedures/roles.ts", "present"],
			["backend/psytogen.ts", "present"],
			["backend/psytogen.ts", "present"],
			["backend/src/wiring/command-runner/commands.ts", "present"],
			["backend/src/wiring/command-runner/commands.ts", "present"],
			["CLAUDE.md", "present"],
			["backend/psytogen.ts", "present"],
			["backend/psytogen.ts", "present"],
			["backend/src/wiring/command-runner/commands.ts", "present"],
			["backend/src/wiring/command-runner/commands.ts", "present"],
			["CLAUDE.md", "present"],
		]);
		expect(
			new Set(
				outcomes
					.filter(([, outcome]) => outcome !== "present")
					.map(([, outcome]) => outcome),
			),
		).toEqual(new Set(["inserted"]));
		expect(read(dir, "backend/src/wiring/worker/registrations.ts")).toContain(
			'import { registration as agentRegistration } from "../../modules/Agent/registration.ts";\nimport { registration as orderRegistration } from "../../modules/Order/registration.ts";\n',
		);
		const models = `${agentModels().join("\n")}\n`;
		expect(
			read(dir, "backend/prisma/schema.prisma").split(models),
		).toHaveLength(2);
		expect(
			read(dir, "CLAUDE.md").split(`${agentBullet().join("\n")}\n`),
		).toHaveLength(2);
		expect(read(dir, "backend/src/modules/Agent/rule.ts")).toContain(
			"export const mayRebuild = rule(hasRole(ADMIN));\n",
		);
	});

	test("the module Agent is written without samples.ts: its decide takes no create, and its tests build their own facts", () => {
		const dir = project();
		const result = addAgent(dir, { now: NOW });
		expect(
			result.written.filter((path) => path.endsWith("/samples.ts")),
		).toEqual([]);
		expect(existsSync(join(dir, "backend/src/modules/Agent/samples.ts"))).toBe(
			false,
		);
	});

	test("a second run writes nothing: every file skipped, every insertion present, the tree byte-equal", () => {
		const dir = project();
		addAgent(dir, { now: NOW });
		const before = tree(dir);
		const again = addAgent(dir, { now: new Date("2026-11-05T09:30:00Z") });
		expect(again.written).toEqual([]);
		expect(new Set(again.insertions.map((each) => each.outcome))).toEqual(
			new Set(["present"]),
		);
		expect(again.byHand).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});

	test("the engineer's edits (a comment on configure, list reflowed, a declaration on one line, a read model's tables reflowed): a second run writes nothing and loses nothing", () => {
		const dir = project();
		addAgent(dir, { now: NOW });
		const edit = (path: string, from: string | RegExp, to: string) => {
			const text = read(dir, path);
			const next = text.replace(from, to);
			expect(next, path).not.toBe(text);
			writeFileSync(join(dir, ...path.split("/")), next);
		};
		const module = "backend/src/modules/Agent";
		edit(
			`${module}/router.ts`,
			"\tconfigure: protectedProcedure\n",
			"\tconfigure: protectedProcedure // mine\n",
		);
		edit(
			`${module}/router.ts`,
			"\tlist: protectedProcedure.input(agentList.input).query(serve(agentList)),\n",
			"\tlist: protectedProcedure\n\t\t.input(agentList.input)\n\t\t.query(serve(agentList)),\n",
		);
		edit(
			`${module}/surfaces.ts`,
			/export const retireSurface = defineSurface\(\{[^}]*\}\);/,
			'export const retireSurface = defineSurface({ name: "agent.retire", module: "Agent" });',
		);
		edit(
			`${module}/readModels.ts`,
			'\ttables: ["agents", "agent_tools", "agent_delegates"],\n',
			'\ttables: [\n\t\t"agents",\n\t\t"agent_tools",\n\t\t"agent_delegates",\n\t],\n',
		);
		const before = tree(dir);
		const again = addAgent(dir, { now: NOW });
		expect(again.written).toEqual([]);
		expect(again.insertions.every((each) => each.outcome === "present")).toBe(
			true,
		);
		expect(tree(dir)).toEqual(before);
	});

	test("refused, nothing written: the agents' keys with no configuration.ts are another's", () => {
		const dir = project();
		addAgent(dir, { now: NOW });
		rmSync(join(dir, "backend", "src", "modules", "Agent", "configuration.ts"));
		expect(refusal(dir)).toBe(
			"add agent is refused, nothing written: backend/src/modules/Agent/router.ts already holds configure, and there is no backend/src/modules/Agent/configuration.ts; add agent did not write it",
		);
	});

	test("the default, role:admin, as --access role:admin: the five procedures on protectedProcedure, the session's builder alone, each offering the service of its name; trpc.ts names no role; the rule admits the role admin, which the tests ask", () => {
		const dir = project();
		const named = project();
		addAgent(dir, { now: NOW });
		addAgent(named, { access: "role:admin", now: NOW });
		expect(tree(named)).toEqual(tree(dir));
		expect(read(dir, "backend/src/providers/procedures/trpc.ts")).not.toContain(
			"ADMIN",
		);
		const router = read(dir, "backend/src/modules/Agent/router.ts");
		for (const key of ["configure", "retire", "list", "get", "follow"]) {
			expect(router).toContain(`\t${key}: protectedProcedure`);
		}
		expect(router).not.toContain("adminProcedure");
		for (const [key, kind] of [
			["configure", "mutation"],
			["retire", "mutation"],
			["list", "query"],
		] as const) {
			const alias = `agent${key[0]?.toUpperCase()}${key.slice(1)}`;
			expect(router.replace(/\s+/g, "")).toContain(
				`${key}:protectedProcedure.input(${alias}.input).${kind}(serve(${alias})),`,
			);
			expect(router).toContain(
				`import { ${key} as ${alias} } from "./services/${key}.ts";\n`,
			);
		}
		expect(read(dir, "backend/src/modules/Agent/rule.ts")).toContain(
			"export const admits = rule(hasRole(ADMIN));",
		);
		for (const [file, imported] of [
			["admin.test.ts", 'import { admits, REFUSED } from "./rule.ts";\n'],
			[
				"entity.test.ts",
				'import { admits, mayRead, REFUSED } from "./rule.ts";\n',
			],
		] as const) {
			const text = read(dir, `backend/src/modules/Agent/${file}`);
			expect(text).toContain(imported);
			expect(text).not.toContain('"admin"');
		}
	});

	test("get and follow offer the module's services, which ask its rule, its role the access's; under signed-in the rule admits every signed-in person, the five on protectedProcedure", () => {
		const dir = project();
		addAgent(dir, { access: "signed-in", now: NOW });
		const router = read(dir, "backend/src/modules/Agent/router.ts");
		for (const key of ["configure", "retire", "list", "get", "follow"]) {
			expect(router).toContain(`\t${key}: protectedProcedure`);
		}
		expect(router).toContain(
			"\tget: protectedProcedure.input(agentGet.input).query(serve(agentGet)),\n",
		);
		expect(router).toContain(
			"\tfollow: protectedProcedure\n\t\t.input(agentFollow.input)\n\t\t.subscription(serveStream(agentFollow)),\n",
		);
		for (const name of ["get", "follow"]) {
			expect(
				read(dir, `backend/src/modules/Agent/services/${name}.ts`),
				name,
			).toContain('import { mayRead, REFUSED } from "../rule.ts";\n');
		}
		expect(read(dir, "backend/src/modules/Agent/rule.ts")).toContain(
			"export const admits = rule(signedIn);",
		);
	});

	test("the lines it prints: the role line after the db:deploy line on the run that writes the module on a role, never on a second run; --access signed-in its warning on every run naming it, and no role line", () => {
		const dir = project();
		const first = addAgent(dir, { now: NOW });
		expect(first.byHand).toHaveLength(2);
		expect(first.byHand[0]).toMatch(
			/^run pnpm --filter \.\/backend db:generate, /,
		);
		expect(first.byHand[1]).toBe(roleLine("admin"));
		expect(addAgent(dir, { now: NOW }).byHand).toEqual([]);

		const editor = project();
		const edited = addAgent(editor, { access: "role:editor", now: NOW });
		expect(edited.byHand).toHaveLength(2);
		expect(edited.byHand[1]).toBe(roleLine("editor"));

		const open = project();
		const opened = addAgent(open, { access: "signed-in", now: NOW });
		expect(opened.byHand).toHaveLength(2);
		expect(opened.byHand[1]).toBe(
			"any signed-in user may configure and retire agents: --access signed-in",
		);
		expect(opened.byHand[1]).toBe(SIGNED_IN_WARNING);
		expect(addAgent(open, { access: "signed-in", now: NOW }).byHand).toEqual([
			SIGNED_IN_WARNING,
		]);
	});

	test("with no --access, a module add agent wrote keeps the access its rule names: signed-in, its warning on every run and nothing written; a role, nothing written and nothing printed", () => {
		const open = project();
		addAgent(open, { access: "signed-in", now: NOW });
		const before = tree(open);
		const again = addAgent(open, { now: NOW });
		expect(again.written).toEqual([]);
		expect(again.byHand).toEqual([SIGNED_IN_WARNING]);
		expect(tree(open)).toEqual(before);
		const editor = project();
		addAgent(editor, { access: "role:editor", now: NOW });
		expect(read(editor, "backend/src/modules/Agent/rule.ts")).toContain(
			'import {\n\tADMIN,\n\tEDITOR,\n\t// psytogen:role-imports\n} from "../../providers/procedures/roles.ts";\n',
		);
		const held = tree(editor);
		const kept = addAgent(editor, { now: NOW });
		expect([kept.written, kept.byHand]).toEqual([[], []]);
		expect(tree(editor)).toEqual(held);
	});

	test("refused, nothing written: an --access naming another than the rule's, naming the rule's and the way to change it; a rule of the project's own named so; the five moved to another builder by hand, nothing refused and nothing written", () => {
		const dir = project();
		addAgent(dir, { access: "signed-in", now: NOW });
		expect(refusal(dir, "role:admin")).toBe(
			"add agent is refused, nothing written: backend/src/modules/Agent/rule.ts admits the agents as signed-in, and --access role:admin names another; the file is the project's and is never rewritten: change its admits by hand, or run add agent without --access",
		);
		const editor = project();
		addAgent(editor, { access: "role:editor", now: NOW });
		expect(refusal(editor, "role:admin")).toBe(
			"add agent is refused, nothing written: backend/src/modules/Agent/rule.ts admits the agents as role:editor, and --access role:admin names another; the file is the project's and is never rewritten: change its admits by hand, or run add agent without --access",
		);
		expect(refusal(editor, "signed-in")).toContain(
			"rule.ts admits the agents as role:editor, and --access signed-in names another",
		);
		const rule = join(editor, "backend", "src", "modules", "Agent", "rule.ts");
		writeFileSync(
			rule,
			readFileSync(rule, "utf8").replace(
				"export const admits = rule(hasRole(EDITOR));",
				'export const admits = rule(hasRole("editor"));',
			),
		);
		expect(refusal(editor, "role:editor")).toBe(
			"add agent is refused, nothing written: backend/src/modules/Agent/rule.ts admits the agents by a rule of its own, and --access role:editor names another; the file is the project's and is never rewritten: change its admits by hand, or run add agent without --access",
		);
		const moved = project();
		addAgent(moved, { now: NOW });
		const router = join(
			moved,
			"backend",
			"src",
			"modules",
			"Agent",
			"router.ts",
		);
		writeFileSync(
			router,
			readFileSync(router, "utf8").replace(
				"\tlist: protectedProcedure",
				"\tlist: adminProcedure",
			),
		);
		const before = tree(moved);
		expect(addAgent(moved, { access: "role:admin", now: NOW }).written).toEqual(
			[],
		);
		expect(tree(moved)).toEqual(before);
	});

	test("refused, nothing written: a project written with --no-auth, naming it; one without the flow worker, naming add flow; an --access other than signed-in or role:<name>", () => {
		expect(refusal(project({ auth: false }))).toBe(
			"add agent is refused, nothing written: this project was written with --no-auth (no backend/src/modules/Auth/hooks.ts); an agent's configuration records the user who made it",
		);
		expect(refusal(project({ flow: false }))).toBe(
			"add agent needs the flow worker, which keeps the agents' read model: add a flow first (psytogen add flow <Module>.<name>)",
		);
		expect(refusal(project(), "anyone")).toBe(
			"--access for add agent must be signed-in or role:<name>; got \"anyone\" (an agent's configuration is an admin's to record)",
		);
	});

	test("refused, nothing written: the module Agent as add module or add entity writes it, the read model agents another module's, the model Agents held, the table agents mapped by another model", () => {
		const bare = project();
		addModule(bare, { name: "Agent" });
		expect(refusal(bare)).toBe(
			"add agent is refused, nothing written: backend/src/modules/Agent/module.ts is there with no entity (as add module Agent writes it), and add agent writes the module Agent whole",
		);
		const moduled = project();
		addModule(moduled, { name: "Agent" });
		addEntity(moduled, { name: "Agent" });
		expect(refusal(moduled)).toBe(
			"add agent is refused, nothing written: backend/src/modules/Agent/facts.ts is there without the facts AgentConfigured and AgentRetired (as add entity Agent writes it)",
		);
		const named = project();
		addReadModel(named, {
			module: "Order",
			name: "agents",
			from: "Order",
			kept: ["on-read"],
			now: NOW,
		});
		expect(refusal(named)).toBe(
			'add agent is refused, nothing written: the module Order already has a read model "agents" (backend/src/modules/Order/readModels.ts), the name the agents\' read model takes; rename that read model',
		);
		const withModel = (model: string) => {
			const dir = project();
			const schema = join(dir, "backend", "prisma", "schema.prisma");
			writeFileSync(
				schema,
				readFileSync(schema, "utf8").replace(
					"// psytogen:models\n",
					`${model}\n\n// psytogen:models\n`,
				),
			);
			return dir;
		};
		expect(refusal(withModel("model Agents {\n  id String @id\n}"))).toBe(
			"add agent is refused, nothing written: backend/prisma/schema.prisma already holds the model Agents",
		);
		const mapped = withModel(
			'model Mine {\n  id String @id\n\n  @@map("agents")\n}',
		);
		expect(refusal(mapped)).toBe(
			"add agent is refused, nothing written: a model of backend/prisma/schema.prisma already maps the table agents",
		);
		expect(existsSync(join(mapped, "backend/src/modules/Agent"))).toBe(false);
	});
});
