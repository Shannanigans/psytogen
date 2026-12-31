import type { FastifyInstance } from "fastify";
import { handle } from "../../providers/offers/offers.ts";
import { webhook as ordersWebhook } from "./services/webhook.ts";

export function registerRoutes(app: FastifyInstance): void {
	app.route({
		method: "POST",
		url: "/webhook/orders",
		handler: handle(ordersWebhook),
	});
}
