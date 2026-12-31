import Fastify from "fastify";
import { health } from "../../modules/Journal/services/health.ts";
import { handle } from "../../providers/offers/offers.ts";

export function buildApp() {
	const app = Fastify();
	app.route({
		method: "GET",
		url: "/health",
		handler: handle(health),
	});
	return app;
}
