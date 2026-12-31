export const service = { name: "ports", path: "backend" };

export const modulePaths = ["backend/src/modules/Shop"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };
