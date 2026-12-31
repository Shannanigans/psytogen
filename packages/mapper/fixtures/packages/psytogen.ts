export const service = { name: "packages", path: "" };

export const modulePaths = ["backend/src/orders"];

export const client = { kind: "layer", name: "client", mayImport: [] };

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const web = {
	kind: "client",
	name: "web",
	path: "client",
	layer: "client",
	form: "spa",
};

export const unmanaged = {
	modules: [{ name: "trpc", path: "backend/src/providers/trpc" }],
	files: [],
};
