import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["packages/*/test/evals/**/*.eval.ts"],
		passWithNoTests: false,
		reporters: ["verbose"],
	},
});
