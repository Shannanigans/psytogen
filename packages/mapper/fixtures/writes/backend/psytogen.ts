export const service = { name: "writes", path: "backend" };

export const modulePaths = ["backend/src/modules/Books"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const db = { kind: "store", name: "db", engine: "postgres" };
