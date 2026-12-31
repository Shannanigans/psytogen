import { defineClient, defineLayer, defineStore } from "../../primitives.js";

export const service = { name: "shop", path: "" };

export const modulePaths = ["modules/orders", "modules/pricing"];

export const features = defineLayer({
	name: "features",
	mayImport: ["services"],
});

export const services = defineLayer({
	name: "services",
	mayImport: [],
});

export const web = defineClient({
	name: "web",
	path: "client",
	layer: "features",
	form: "spa",
});

export const main = defineStore({
	name: "main",
	engine: "postgres",
});
