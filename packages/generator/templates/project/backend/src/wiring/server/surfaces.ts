import { defineSurface } from "@psytogen/mapper/declare";

export const healthSurface = defineSurface({
	name: "GET /health",
	module: "Server",
});
