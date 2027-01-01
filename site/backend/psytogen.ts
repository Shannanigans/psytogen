import * as psytogen from "@psytogen/mapper/declare";

export const service = { name: "site", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Journal",
	"backend/src/wiring/server",
	"backend/src/wiring/worker",
	"backend/src/wiring/trpc",
	"backend/src/providers/procedures",
	"backend/src/providers/offers",
	"backend/src/providers/env",
	"backend/src/providers/csp",
	"backend/src/providers/database",
	"backend/src/api/router",
	"backend/src/paths",
	"backend/src/providers/pages",
	"backend/src/providers/purge",
	"backend/src/wiring/clients/web",
	"backend/src/modules/Policies",
	"backend/src/modules/Deploy",
	"backend/src/providers/command",
	"backend/src/wiring/command-runner",
	"backend/src/modules/MailingList",
	// psytogen:modulePaths
];

export const settings = {
	include: [
		"backend/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
		"clients/web/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
		// psytogen:include
	],
	external: [
		"backend/generated",
		"backend/test",
		"clients/web/build",
		// psytogen:external
	],
	reader: "fastify-trpc",
	optOuts: [
		{
			file: "backend/src/modules/MailingList/rule.ts",
			why: "mayIssue admits a command alone, whoever runs it; no word of the rule vocabulary tells a caller's source",
		},
	],
	// psytogen:settings
};

export const modules = psytogen.defineLayer({
	name: "modules",
	mayImport: ["providers", "paths"],
});

export const providers = psytogen.defineLayer({
	name: "providers",
	mayImport: ["paths"],
});

export const paths = psytogen.defineLayer({
	name: "paths",
	mayImport: [],
});

export const wiring = psytogen.defineLayer({
	name: "wiring",
	mayImport: ["modules", "providers", "paths"],
});

export const api = psytogen.defineLayer({
	name: "api",
	mayImport: ["wiring"],
});

export const client = psytogen.defineLayer({
	name: "client",
	mayImport: ["api", "paths"],
});
// psytogen:layers

export const web = psytogen.defineClient({
	name: "web",
	path: "clients/web",
	layer: "client",
	form: "ssr",
});
// psytogen:clients

export const db = psytogen.defineStore({ name: "db", engine: "postgres" });

export const unmanaged = {
	modules: [
		// psytogen:unmanaged
	],
	files: [],
};
