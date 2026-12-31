export const service = { name: "fact-evolution", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Stock",
];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "none",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };
