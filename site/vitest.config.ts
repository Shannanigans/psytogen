import { configDefaults, defineConfig } from "vitest/config";
import { testEnvironment } from "./backend/test/environment.ts";

testEnvironment();

export default defineConfig({
	test: {
		include: ["**/src/**/*.test.{ts,tsx}"],
		exclude: [...configDefaults.exclude, "**/evals/**"],
		passWithNoTests: false,
		reporters: ["verbose"],
		fsModuleCache: false,
	},
});
