// One test file at a time: they share `template-copies.json`.

import { spawnSync } from "node:child_process";

const TESTS = [
	"agent",
	"command",
	"flow",
	"agent-type",
	"eval",
	"page",
	"read-model",
	"surface",
	"table",
].map((name) => `packages/generator/src/add-${name}.test.ts`);

const run = spawnSync(
	"pnpm",
	["exec", "vitest", "run", "--no-file-parallelism", ...TESTS],
	{
		stdio: "inherit",
		env: { ...process.env, PSYTOGEN_FIXTURES: "write" },
	},
);
process.exit(run.status ?? 1);
