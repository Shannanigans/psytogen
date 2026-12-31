import * as psytogen from "@psytogen/mapper/declare";

export const service = { name: "demo", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Auth",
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
	"backend/src/modules/Order",
	"backend/src/providers/pages",
	"backend/src/providers/command",
	"backend/src/wiring/command-runner",
	// psytogen:modulePaths
];

export const settings = {
	include: [
		"backend/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
		// psytogen:include
	],
	external: [
		"backend/generated",
		"backend/test",
		// psytogen:external
	],
	reader: "fastify-trpc",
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

// psytogen:layers

// psytogen:clients

export const db = psytogen.defineStore({ name: "db", engine: "postgres" });

export const unmanaged = {
	modules: [
		// psytogen:unmanaged
	],
	files: [],
};
