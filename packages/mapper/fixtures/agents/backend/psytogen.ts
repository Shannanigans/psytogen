export const service = { name: "agents", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Support",
	"backend/src/modules/Agents",
	"backend/src/modules/Claims",
	"backend/src/modules/Journal",
];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const unmanaged = {
	modules: [
		{ name: "trpc", path: "backend/src/providers/procedures" },
		{ name: "models", path: "backend/src/providers/models" },
	],
	files: [],
};
