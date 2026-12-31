export const service = { name: "read-models", path: "backend" };

export const modulePaths = ["backend/src/modules/Books"];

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
	modules: [{ name: "providers", path: "backend/src/providers" }],
	files: [
		"backend/src/wiring/server/app.ts",
		"backend/src/wiring/trpc/appRouter.ts",
	],
};
