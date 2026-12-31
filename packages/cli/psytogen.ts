import { defineLayer } from "@psytogen/mapper";

export const service = { name: "psytogen", path: "packages/cli" };

export const modulePaths = [
	"packages/mapper/src",
	"packages/cli/src",
	"packages/generator/src",
	"packages/flow/src",
	"packages/model/src",
	"packages/runtime/src",
	"packages/observatory/src",
];

export const settings = {
	include: ["packages/*/src/**/*.ts", "packages/*/src/**/*.tsx"],
	external: [
		"site",
		"scripts",
		"packages/flow/test/fixtures",
		"packages/runtime/test/fixtures",
	],
	reader: "fastify-trpc",
	optOuts: [
		{
			file: "packages/cli/src/pipeline.ts",
			why: "loads the project's psytogen.ts and, for migrate, backfill and plan, its registrations, its env.ts and its deploy adapter, named at run time",
		},
		{
			file: "packages/mapper/src/extract.ts",
			why: "loads the project's psytogen.ts and declaration files, named at run time",
		},
		{
			file: "packages/generator/src/add-client.test.ts",
			why: "loads a stubbed copy of the Vite config the test generates",
		},
		{
			file: "packages/generator/src/clients/ssr.test.ts",
			why: "loads a stubbed copy of the Vite config the test generates",
		},
	],
};

export const core = defineLayer({ name: "core", mayImport: [] });

export const edge = defineLayer({ name: "edge", mayImport: ["core"] });
