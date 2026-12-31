import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["packages/*/src/**/guarantees/**/*.parity.ts"],
		passWithNoTests: false,
		reporters: ["verbose"],
	},
});
