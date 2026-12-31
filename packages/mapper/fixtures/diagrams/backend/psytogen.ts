export const service = { name: "diagrams", path: "backend" };

export const modulePaths = [
	"backend/src/modules/Order",
	"backend/src/modules/Journal",
	"backend/src/providers/database",
	"backend/src/providers/offers",
	"backend/src/wiring/server",
	"backend/src/wiring/worker",
];

export const settings = {
	include: ["backend/src/**/*.ts"],
	reader: "fastify-trpc",
};

export const modules = { kind: "layer", name: "modules", mayImport: [] };

export const providers = { kind: "layer", name: "providers", mayImport: [] };

export const wiring = {
	kind: "layer",
	name: "wiring",
	mayImport: ["modules", "providers"],
};

export const unmanaged = {
	modules: [{ name: "rates", path: "backend/src/providers/rates" }],
	files: [],
};

export const db = { kind: "store", name: "db", engine: "postgres" };
