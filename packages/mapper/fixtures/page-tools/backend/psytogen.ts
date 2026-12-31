export const service = { name: "page-tools", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Stock",
];

export const settings = {
	include: ["backend/src/**/*.ts", "client/**/*.ts"],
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

export const unmanaged = {
	modules: [{ name: "providers", path: "backend/src/providers" }],
	files: [],
};
