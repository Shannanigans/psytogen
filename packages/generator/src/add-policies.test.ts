import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { addClient } from "./add-client.js";
import { addModule } from "./add-module.js";
import { addPage, POLICY_PACKAGES } from "./add-page.js";
import { addPolicies, POLICIES_FILE } from "./add-policies.js";
import { filesUnder, WITH_AUTH } from "./fixtures.support.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const read = (dir: string, path: string) =>
	readFileSync(join(dir, path), "utf8");

const tree = (dir: string) =>
	Object.fromEntries(filesUnder(dir).map((path) => [path, read(dir, path)]));

function project(form: "spa" | "ssr", auth = true): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-policies-"));
	made.push(dir);
	newProject(dir, { ...WITH_AUTH, auth });
	addClient(dir, { client: "web", form, base: "/" });
	return dir;
}

const terms = (form: "spa" | "ssr") => ({
	name: "terms",
	path: "/terms",
	policy: "terms",
	...(form === "ssr" ? { render: "server" } : {}),
});

for (const auth of [true, false]) {
	test(`add policies, ${auth ? "with" : "without"} auth, writes the module, offers read to anyone, says what to do next and, run again, writes nothing`, () => {
		const dir = project("spa", auth);
		const first = addPolicies(dir);
		expect(first.insertions.map((i) => i.outcome)).not.toContain("absent");
		expect(first.byHand).toHaveLength(1);
		expect(first.byHand?.[0]).toContain("add page terms");
		expect(
			read(dir, "backend/src/modules/Policies/policies/terms/1.md"),
		).toContain("This is an example");
		expect(read(dir, "backend/src/modules/Policies/router.ts")).toMatch(
			/read: publicProcedure/,
		);
		expect(read(dir, "clients/web/package.json")).not.toContain("markdown");
		const before = tree(dir);
		const again = addPolicies(dir);
		expect(again.written).toEqual([]);
		expect(again.byHand).toBeUndefined();
		expect(tree(dir)).toEqual(before);
	});
}

test("add policies keeps the policies the project states", () => {
	const dir = project("spa");
	addPolicies(dir);
	writeFileSync(join(dir, POLICIES_FILE), "// the project's own\n");
	addPolicies(dir);
	expect(read(dir, POLICIES_FILE)).toBe("// the project's own\n");
});

for (const form of ["spa", "ssr"] as const) {
	test(`a policy page of an ${form} client is open to anyone, pins what shows its text in that client alone and, run again, writes nothing`, () => {
		const dir = project(form);
		addPolicies(dir);
		const added = addPage(dir, terms(form));
		expect(added.into).toBe("clients/web/package.json");
		expect(
			JSON.parse(read(dir, "clients/web/package.json")).dependencies,
		).toMatchObject(POLICY_PACKAGES);
		expect(read(dir, "backend/package.json")).not.toContain("markdown");
		const before = tree(dir);
		const again = addPage(dir, terms(form));
		expect(again.written).toEqual([]);
		expect(again.dependencies).toBeUndefined();
		expect(tree(dir)).toEqual(before);
	});
}

test("add policies refuses a Policies module it did not write, nothing written", () => {
	const dir = project("spa");
	addModule(dir, { name: "Policies" });
	const before = tree(dir);
	expect(() => addPolicies(dir)).toThrow(/this command did not write it/);
	expect(tree(dir)).toEqual(before);
});

test("a policy page is refused, nothing written, before add policies, for a policy not stated, behind a sign-in, beside --reads, and by an ssr client rendered any way but on the server", () => {
	const dir = project("ssr");
	const refused = (options: object, why: RegExp) => {
		const before = tree(dir);
		expect(() => addPage(dir, { ...terms("ssr"), ...options })).toThrow(why);
		expect(tree(dir)).toEqual(before);
	};
	refused({}, /add policies first/);
	addPolicies(dir);
	refused({ policy: "privacy" }, /names no policy .* it states terms/);
	refused({ policy: 'a"b' }, /--policy must name a policy in letters/);
	refused({ access: "signed-in" }, /--access anyone alone/);
	refused({ reads: "Order", path: "/terms/:id" }, /refused with --reads/);
	refused({ render: "static" }, /--policy takes --render server/);
	refused({ render: "client" }, /--policy takes --render server/);
});
