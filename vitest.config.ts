import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["packages/*/src/**/*.test.{ts,tsx}"],
		exclude: [...configDefaults.exclude, "**/evals/**"],
		passWithNoTests: false,
		reporters: ["verbose"],
		css: { include: [/\.css\?raw$/] },
	},
});
