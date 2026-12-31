export const service = { name: "flows", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Stock",
];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const unmanaged = {
	modules: [{ name: "flows", path: "backend/src/providers/flows" }],
	files: [],
};
