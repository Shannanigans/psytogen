import { defineConfig } from "vitest/config";

// No `.env` is loaded: a live run takes its key from the shell alone.
export default defineConfig({
	test: {
		include: ["packages/*/test/live/**/*.test.ts"],
		passWithNoTests: false,
		reporters: ["verbose"],
	},
});
