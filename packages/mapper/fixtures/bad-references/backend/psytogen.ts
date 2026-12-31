export const service = { name: "bad-references", path: "backend" };

export const modulePaths = ["backend/src/modules/Order"];

export const settings = {
	include: ["backend/src/**/*.ts", "web/**/*.ts"],
	reader: "none",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const web = {
	kind: "client",
	name: "web",
	path: "web",
	layer: "modules",
	form: "spa",
};

export const main = { kind: "store", name: "main", engine: "postgres" };

export const orders = {
	kind: "table",
	name: "orders",
	store: "main",
	derived: false,
	relations: [{ to: "customer", cardinality: "1-n" }],
};
