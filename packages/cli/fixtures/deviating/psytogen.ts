export const service = { name: "deviating", path: "" };

export const modulePaths = ["modules/orders", "routes/http"];

export const routes = { kind: "layer", name: "routes", mayImport: ["modules"] };

export const modules = { kind: "layer", name: "modules", mayImport: [] };
