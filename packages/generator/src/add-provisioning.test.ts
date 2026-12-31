import {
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
import { addProvisioning } from "./add-provisioning.js";
import { newProject } from "./new-project.js";
import { readTemplates, templateDirectory } from "./templates.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const tree = (dir: string, prefix = ""): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			Object.assign(out, tree(dir, path));
		} else {
			out[path] = readFileSync(join(dir, path), "utf8");
		}
	}
	return out;
};

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const project = (auth = true): string => {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-provisioning-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		...(auth ? {} : { auth: false }),
	});
	return dir;
};

const WRITTEN = [
	"backend/src/modules/Auth/commands/index.ts",
	"backend/src/modules/Auth/commands/provision.test.ts",
	"backend/src/modules/Auth/commands/provision.ts",
	"backend/src/modules/Auth/commands/setRole.test.ts",
	"backend/src/modules/Auth/commands/setRole.ts",
	"backend/src/modules/Auth/commands/users.test.ts",
	"backend/src/modules/Auth/commands/users.ts",
	"backend/src/modules/Auth/gateways/credential.ts",
	"backend/src/modules/Auth/services/provision.test.ts",
	"backend/src/modules/Auth/services/provision.ts",
	"backend/src/modules/Auth/services/setRole.test.ts",
	"backend/src/modules/Auth/services/setRole.ts",
	"backend/src/modules/Auth/services/users.test.ts",
	"backend/src/modules/Auth/services/users.ts",
	"backend/src/modules/Auth/users.ts",
	"backend/src/providers/command/command.ts",
	"backend/src/providers/command/module.ts",
	"backend/src/wiring/command-runner/commands.test.ts",
	"backend/src/wiring/command-runner/commands.ts",
	"backend/src/wiring/command-runner/main.ts",
	"backend/src/wiring/command-runner/module.ts",
	"backend/test/integrated/Auth.provision.test.ts",
	"backend/test/integrated/Auth.setRole.test.ts",
	"backend/test/integrated/Auth.users.test.ts",
	"package.json",
];

const SET = {
	"backend/src/modules/Auth/commands/provision.ts": "command.ts",
	"backend/src/modules/Auth/commands/provision.test.ts": "command.test.ts",
	"backend/src/modules/Auth/gateways/credential.ts": "credential.ts",
	"backend/src/modules/Auth/services/provision.ts": "provision.ts",
	"backend/src/modules/Auth/services/provision.test.ts": "provision.test.ts",
	"backend/src/modules/Auth/services/setRole.ts": "service.ts",
	"backend/src/modules/Auth/services/setRole.test.ts": "service.test.ts",
	"backend/test/integrated/Auth.provision.test.ts": "integrated.test.ts",
	"backend/test/integrated/Auth.setRole.test.ts": "service.integrated.test.ts",
	"backend/src/modules/Auth/services/users.ts": "users.ts",
	"backend/src/modules/Auth/services/users.test.ts": "users.test.ts",
	"backend/src/modules/Auth/users.ts": "users-read.ts",
	"backend/test/integrated/Auth.users.test.ts": "users.integrated.test.ts",
};

describe("addProvisioning", () => {
	test("on a project with sign-in: every file, those of the set byte-equal to it, the commands offering provision and setRole, both commands in the registry and neither declared, Auth's rule gains maySetRole with key rules kept, and a second run that writes nothing", () => {
		const dir = project();
		const beforeRule = read(dir, "backend/src/modules/Auth/rule.ts");
		expect(beforeRule).toContain("mayIssueKey");
		expect(beforeRule).toContain("mayHoldKeys");
		expect(beforeRule).not.toContain("maySetRole");
		const result = addProvisioning(dir);
		expect(result.written).toEqual(WRITTEN);
		expect(result.skipped).toEqual([]);
		const set = readTemplates(templateDirectory("provisioning"));
		for (const [path, template] of Object.entries(SET)) {
			expect(read(dir, path), path).toBe(set[template]);
		}
		const rules = read(dir, "backend/src/modules/Auth/rule.ts");
		expect(rules).toContain("mayIssueKey");
		expect(rules).toContain("mayHoldKeys");
		expect(rules).toContain("export const maySetRole = rule(hasRole(ADMIN));");
		expect(rules).toContain("SET_ROLE_REFUSED");
		expect(rules).toContain(
			"export const mayListUsers = rule(hasRole(ADMIN));",
		);
		expect(read(dir, "backend/src/modules/Auth/commands/users.ts")).toContain(
			'import { users as authUsers } from "../services/users.ts";',
		);
		const offer = read(dir, "backend/src/modules/Auth/commands/setRole.ts");
		expect(offer).toContain(
			'import { setRole as authSetRole } from "../services/setRole.ts";',
		);
		expect(offer).toContain('name: "auth.setRole",');
		const registry = read(dir, "backend/src/modules/Auth/commands/index.ts");
		expect(registry).toContain("provisionCommand,");
		expect(registry).toContain("setRoleCommand,");
		expect(read(dir, "backend/src/modules/Auth/module.ts")).not.toContain(
			"Command",
		);
		const before = tree(dir);
		expect(addProvisioning(dir).written).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});

	test("a project written --no-auth, and one whose own Auth rule.ts holds no anchors, are refused, and nothing is written", () => {
		const dir = project(false);
		const before = tree(dir);
		expect(() => addProvisioning(dir)).toThrow(
			"add provisioning needs a project with sign-in: this one was written --no-auth, so it has no users to provision",
		);
		expect(tree(dir)).toEqual(before);
		const own = project();
		writeFileSync(
			join(own, "backend/src/modules/Auth/rule.ts"),
			"export const mine = true;\n",
		);
		const held = tree(own);
		expect(() => addProvisioning(own)).toThrow(
			/add provisioning is refused, nothing written: backend\/src\/modules\/Auth\/rule\.ts holds no single/,
		);
		expect(tree(own)).toEqual(held);
	});
});
