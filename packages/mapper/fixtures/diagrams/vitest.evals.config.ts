import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const flow = fileURLToPath(new URL("../../../flow/", import.meta.url));

export default defineConfig({
	resolve: {
		alias: [
			{ find: /^@psytogen\/flow$/, replacement: flow },
			{ find: /^effect$/, replacement: `${flow}node_modules/effect` },
		],
	},
	test: {
		include: ["**/src/**/evals/**/*.eval.ts"],
		passWithNoTests: false,
		reporters: ["verbose"],
	},
});
