import type { FastifyInstance } from "fastify";

export function mountAuth(
	app: FastifyInstance,
	auth: { handler: (request: Request) => Promise<Response> },
): void {
	app.route({
		method: ["GET", "POST"],
		url: "/api/auth/*",
		handler: async (request) =>
			auth.handler(new Request(`http://localhost${request.url}`)),
	});
}
