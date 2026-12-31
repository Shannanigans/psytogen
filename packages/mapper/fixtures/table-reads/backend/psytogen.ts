export const service = { name: "table-reads", path: "backend" };

export const modulePaths = ["backend/src/modules/Document"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const db = { kind: "store", name: "db", engine: "postgres" };

export const unmanaged = {
	modules: [
		{ name: "providers", path: "backend/src/providers" },
		{ name: "wiring", path: "backend/src/wiring" },
	],
	files: [],
};
