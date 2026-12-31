export const service = { name: "duplicate-names", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Orders",
];

export const settings = { include: ["backend/src/**/*.ts"], reader: "none" };

export const modules = { kind: "layer", name: "modules", mayImport: [] };
