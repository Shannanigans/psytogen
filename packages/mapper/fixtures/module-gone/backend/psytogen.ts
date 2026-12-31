export const service = { name: "module-gone", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Stock",
	"backend/src/modules/Gone",
];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "none",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const stock = {
	kind: "module",
	name: "Stock",
	path: "backend/src/modules/Stock",
	layer: "modules",
	pages: [],
	tables: [],
};
