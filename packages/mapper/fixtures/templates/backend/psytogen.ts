export const service = { name: "templates", path: "backend" };

export const modulePaths = ["backend/src/modules/Mail"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };
