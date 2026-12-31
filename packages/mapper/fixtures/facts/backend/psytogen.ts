export const service = { name: "facts", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Stock",
];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };
