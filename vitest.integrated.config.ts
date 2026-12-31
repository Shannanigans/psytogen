import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const env = fileURLToPath(new URL("./.env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);

export default defineConfig({
	test: {
		globalSetup: [
			"packages/flow/test/setup.ts",
			"packages/cli/test/integrated/setup.ts",
		],
		include: ["packages/*/test/integrated/**/*.test.ts"],
		exclude: [...configDefaults.exclude, "**/evals/**"],
		passWithNoTests: false,
		testTimeout: 20_000,
		reporters: ["verbose"],
	},
});
