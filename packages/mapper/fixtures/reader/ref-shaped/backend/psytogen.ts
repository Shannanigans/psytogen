export const service = { name: "ref-shaped", path: "backend" };

export const modulePaths = ["backend/src/modules/Orders"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const client = { kind: "layer", name: "client", mayImport: ["modules"] };

export const web = {
	kind: "client",
	name: "web",
	path: "client",
	layer: "client",
	form: "spa",
};

export const db = { kind: "store", name: "db", engine: "postgres" };

export const unmanaged = {
	modules: [
		{ name: "Auth", path: "backend/src/modules/Auth" },
		{ name: "Catalog", path: "backend/src/modules/Catalog" },
		{ name: "Reviews", path: "backend/src/modules/Reviews" },
		{ name: "System", path: "backend/src/modules/System" },
		{ name: "providers", path: "backend/src/providers" },
		{ name: "wiring", path: "backend/src/wiring" },
	],
	files: ["backend/src/paths/web.ts"],
};
