import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { Manifest } from "../manifest.js";
import { renderText } from "../render.js";
import { readTree } from "../tree.js";
import { POLICY_FORM, readPolicies } from "./policies.js";
import { sha256 } from "./templates.js";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0))
		rmSync(root, { recursive: true, force: true });
});

const FILE = "src/Policies/policies.ts";
const IMPORT = 'import { policy } from "@psytogen/runtime";\n';

const version = (n: number, from: string, more = "askAgain: false") =>
	`{ version: ${n}, from: "${from}", text: new URL("./policies/terms/${n}.md", import.meta.url), ${more} }`;

const terms = (...versions: string[]) =>
	`${IMPORT}export const terms = policy({ name: "terms", asks: "acceptance", versions: [${versions.join(", ")}] });\n`;

function read(files: Record<string, string>) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-policies-"));
	roots.push(root);
	const texts = { "src/Policies/policies/terms/1.md": "An example.\n" };
	for (const [path, text] of Object.entries({ ...texts, ...files })) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	const module = (name: string) => ({
		kind: "module" as const,
		name,
		path: `src/${name}`,
		layer: "module",
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
	});
	const manifest: Manifest = {
		version: 3,
		service: { name: "demo", path: "" },
		layers: [],
		clients: [],
		stores: [],
		modules: [module("Policies"), module("Other")],
		unmanaged: { modules: [], files: [] },
	};
	return readPolicies({
		root,
		service: "",
		tree: readTree(root),
		manifest,
		options: {},
	});
}

test("a policy in its form is read whole, each version's text hashed the same whichever line endings it has", () => {
	const second = version(2, "2026-03-01", "askAgain: true");
	expect(
		read({
			[FILE]: terms(version(1, "2026-01-01"), second),
			"src/Policies/policies/terms/2.md": "Another.\r\n",
		}),
	).toEqual({
		policies: [
			{
				name: "terms",
				module: "Policies",
				asks: "acceptance",
				file: FILE,
				versions: [
					{
						version: 1,
						from: "2026-01-01",
						askAgain: false,
						text: "src/Policies/policies/terms/1.md",
						hash: sha256("An example.\n"),
					},
					{
						version: 2,
						from: "2026-03-01",
						askAgain: true,
						text: "src/Policies/policies/terms/2.md",
						hash: sha256("Another.\n"),
					},
				],
			},
		],
		unresolved: [],
	});
});

test("the text map holds a row for each version, and no table where there is no policy", () => {
	const { policies } = read({ [FILE]: terms(version(1, "2026-01-01")) });
	const base: Manifest = {
		version: 3,
		service: { name: "demo", path: "" },
		layers: [],
		clients: [],
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
	};
	expect(renderText({ ...base, policies })).toMatch(
		/^terms +\| Policies +\| acceptance +\| 1 +\| from 2026-01-01 +\| src\/Policies\/policies\/terms\/1\.md/m,
	);
	expect(renderText(base)).not.toContain("Policy versions");
});

describe("what is not in the form is a line naming it, and no policy", () => {
	const one = version(1, "2026-01-01");
	const stated = `{ name: "terms", asks: "acceptance", versions: [${one}] }`;
	const other: Record<string, string> = {
		"its facts from elsewhere": `${IMPORT}const stated = ${stated};\nexport const terms = policy(stated);`,
		"a name that is not its export's": `${IMPORT}export const conditions = policy(${stated});`,
		"no export": `${IMPORT}const terms = policy(${stated});`,
		"a key it does not take": terms(
			version(1, "2026-01-01", "askAgain: false, note: 1"),
		),
		"a key left out": terms(
			version(1, "2026-01-01").replace(", askAgain: false", ""),
		),
		"a spread": terms(one.replace("askAgain: false", "...rest")),
		"its versions a variable": `${IMPORT}const versions = [${one}];\nexport const terms = policy({ name: "terms", asks: "acceptance", versions });`,
		"a day computed": terms(one.replace('"2026-01-01"', "today()")),
		"an ask it does not know": terms(one).replace("acceptance", "agreement"),
		"a text above its directory": terms(
			one.replace("./policies", "./../policies"),
		),
		"no version": terms(),
		"a namespace's": `import * as runtime from "@psytogen/runtime";\nexport const terms = runtime.policy(${stated});`,
		"never called": `${IMPORT}export const define = policy;`,
	};
	test.each(Object.entries(other))("%s", (_, text) => {
		const { policies, unresolved } = read({ [FILE]: text });
		expect(policies).toEqual([]);
		expect(unresolved).toHaveLength(1);
		expect(unresolved[0]?.file).toBe(FILE);
		expect(unresolved[0]?.text.startsWith(`${POLICY_FORM}: `)).toBe(true);
	});

	test.each(["src/Policies/terms.ts", "src/policies.ts"])(
		"another file than its module's policies.ts: %s",
		(file) => {
			const { policies, unresolved } = read({ [file]: terms(one) });
			expect(policies).toEqual([]);
			expect(unresolved.map((u) => u.file)).toEqual([file]);
		},
	);
});

test("a text that is no file and a second policy of one name are each a line of their own; a test's policy is none", () => {
	const one = version(1, "2026-01-01");
	expect(read({ [FILE]: terms(version(3, "2026-01-01")) })).toEqual({
		policies: [],
		unresolved: [
			{
				file: FILE,
				text: "the policy terms names a text that is no file: src/Policies/policies/terms/3.md",
			},
		],
	});
	const twice = read({
		[FILE]: terms(one),
		"src/Policies/policies.test.ts": terms(one),
		"src/Other/policies.ts": terms(one),
		"src/Other/policies/terms/1.md": "Other.\n",
	});
	expect(twice.policies.map((p) => p.file)).toEqual(["src/Other/policies.ts"]);
	expect(twice.unresolved).toEqual([
		{
			file: FILE,
			text: "a second policy named terms: src/Other/policies.ts holds the first; name it otherwise",
		},
	]);
});
