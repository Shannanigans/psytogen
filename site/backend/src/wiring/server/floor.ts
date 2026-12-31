import type { FastifyInstance, FastifyRequest } from "fastify";

/** A service's run ends before its write is committed, so a floor inside the service would answer a press that writes later. */
export function mountFloor(
	app: FastifyInstance,
	procedure: string,
	ms: number,
): void {
	const began = new WeakMap<FastifyRequest, number>();
	app.addHook("onRoute", (route) => {
		if (route.url !== "/trpc/:path") return;
		const before = route.preParsing ?? [];
		route.preParsing = [
			...(Array.isArray(before) ? before : [before]),
			async (request, _reply, payload) => {
				began.set(request, performance.now());
				return payload;
			},
		];
	});
	app.addHook("onSend", async (request, _reply, payload) => {
		const { path } = (request.params ?? {}) as { path?: unknown };
		const called =
			request.routeOptions.url === "/trpc/:path" &&
			typeof path === "string" &&
			path.split(",").includes(procedure);
		const from = began.get(request);
		const left = from === undefined ? ms : ms - (performance.now() - from);
		if (called && left > 0) {
			await new Promise((done) => setTimeout(done, left));
		}
		return payload;
	});
}
