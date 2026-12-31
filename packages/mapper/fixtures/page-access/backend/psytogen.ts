export const service = { name: "page-access", path: "backend" };

export const modulePaths = ["backend/src/modules/Order", "backend/src/paths"];

export const settings = {
	include: [
		"backend/src/**/*.ts",
		"client/**/*.ts",
		"client/**/*.tsx",
		"site/**/*.ts",
		"site/**/*.tsx",
	],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const paths = { kind: "layer", name: "paths", mayImport: [] };

export const client = {
	kind: "layer",
	name: "client",
	mayImport: ["modules", "paths"],
};

export const web = {
	kind: "client",
	name: "web",
	path: "client",
	layer: "client",
	form: "spa",
};

export const site = {
	kind: "client",
	name: "site",
	path: "site",
	layer: "client",
	form: "ssr",
};
