export const service = { name: "flow-waits", path: "backend" };

export const modulePaths = ["backend/src/modules/Order"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const unmanaged = {
	modules: [{ name: "trpc", path: "backend/src/providers/procedures" }],
	files: [],
};
