import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterEach, expect, test } from "vitest";
import { deployRead } from "./deployRead.js";

let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

const hostWith = async (files: Readonly<Record<string, string>>) => {
	root = mkdtempSync(join(tmpdir(), "psytogen-host-"));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return (await Effect.runPromise(deployRead(root))).host;
};

const SCRIPT = { "deploy/pre-deploy.sh": 'step "the plan" plan\n' };

test("a host no adapter answers for is said to be not known, with why, and stops nothing", async () => {
	expect(await hostWith({})).toBeUndefined();
	expect(await hostWith(SCRIPT)).toMatch(/^not known: no deploy adapter;/);
	expect(
		await hostWith({
			...SCRIPT,
			"backend/src/modules/Deploy/gateways/deploy.ts":
				'export const rollout = () => { throw new Error("no adapter\\nmore"); };\n',
		}),
	).toBe("not known: no adapter");
});
