import { defineConfig } from "vitest/config";
import { checkStart, loadEnv } from "./backend/src/providers/env/env.ts";
import { announceModels } from "./backend/src/providers/models/models.ts";
import { testEnvironment } from "./backend/test/environment.ts";

testEnvironment();
loadEnv();
await checkStart(announceModels);

export default defineConfig({
	test: {
		include: ["**/test/live/**/*.test.ts"],
		passWithNoTests: false,
		testTimeout: 60_000,
		reporters: ["verbose"],
	},
});
