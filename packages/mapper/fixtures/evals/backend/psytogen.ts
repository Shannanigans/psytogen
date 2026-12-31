export const service = { name: "evals", path: "backend" };

export const modulePaths = ["backend/src/modules/Order"];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "none",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const unmanaged = { modules: [], files: [] };
