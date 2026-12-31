export const service = { name: "commands", path: "" };

export const modulePaths = ["src/ops", "src/providers/env"];

export const settings = {
	include: ["src/**/*.ts"],
	reader: "fastify-trpc",
};

export const ops = { kind: "layer", name: "ops", mayImport: ["providers"] };

export const providers = { kind: "layer", name: "providers", mayImport: [] };
