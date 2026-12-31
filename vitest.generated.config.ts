import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		globalSetup: ["packages/cli/test/generated/setup.ts"],
		include: ["packages/cli/test/generated/**/*.test.ts"],
		exclude: [...configDefaults.exclude, "**/evals/**"],
		passWithNoTests: false,
		testTimeout: 20_000,
		reporters: ["verbose"],
	},
});
