import * as psytogen from "@psytogen/mapper/declare";

export const service = { name: "{{name}}", path: "backend" };

export const modulePaths = [
	"backend/src/providers/env",
	// psytogen:modulePaths
];

export const settings = {
	include: ["backend/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}"],
	reader: "fastify-trpc",
};

export const modules = psytogen.defineLayer({
	name: "modules",
	mayImport: ["providers"],
});

export const providers = psytogen.defineLayer({
	name: "providers",
	mayImport: [],
});

export const wiring = psytogen.defineLayer({
	name: "wiring",
	mayImport: ["modules", "providers"],
});

export const unmanaged = {
	modules: [
		// psytogen:unmanaged
	],
	files: [],
};
