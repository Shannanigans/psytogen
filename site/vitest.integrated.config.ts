import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { loadEnv } from "./backend/src/providers/env/env.ts";
import { testEnvironment } from "./backend/test/environment.ts";

testEnvironment();
loadEnv();

export default defineConfig({
	test: {
		globalSetup: [
			fileURLToPath(new URL("./backend/test/setup.ts", import.meta.url)),
		],
		// psytogen:test-setup
		include: ["**/test/integrated/**/*.test.ts"],
		exclude: [...configDefaults.exclude, "**/evals/**"],
		passWithNoTests: false,
		// Vitest's 5000 ms fails while another run's databases are created and dropped on the same server.
		testTimeout: 20_000,
		reporters: ["verbose"],
	},
});
