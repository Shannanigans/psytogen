import { defineSurface } from "@psytogen/mapper/declare";

export const authGetSurface = defineSurface({
	name: "GET /api/auth/*",
	module: "Auth",
});

export const authPostSurface = defineSurface({
	name: "POST /api/auth/*",
	module: "Auth",
});

export const meSurface = defineSurface({
	name: "auth.me",
	module: "Auth",
});

// psytogen:surfaces
