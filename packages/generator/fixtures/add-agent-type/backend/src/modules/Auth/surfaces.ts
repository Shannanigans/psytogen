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

export const inboxSurface = defineSurface({
	name: "auth.inbox",
	module: "Auth",
});
export const markReadSurface = defineSurface({
	name: "auth.markRead",
	module: "Auth",
});
export const waitingSurface = defineSurface({
	name: "auth.waiting",
	module: "Auth",
});
export const answerSurface = defineSurface({
	name: "auth.answer",
	module: "Auth",
});
// psytogen:surfaces
