import { defineConfig } from "vitest/config";
import { testEnvironment } from "./backend/test/environment.ts";

testEnvironment();

export default defineConfig({
	test: {
		include: ["**/src/**/evals/**/*.eval.ts"],
		passWithNoTests: false,
		reporters: ["verbose"],
	},
});
