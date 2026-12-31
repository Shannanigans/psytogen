import type { FastifyInstance } from "fastify";
import {
	handle,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import { ping as orderPing } from "./services/ping.ts";
// psytogen:imports

export function registerRoutes(app: FastifyInstance): void {
	app.route({
		method: "GET",
		url: "/order/ping",
		handler: handle(orderPing),
	});
	// psytogen:routes
}
