import type { FastifyInstance } from "fastify";
import {
	handle,
	// psytogen:offer-imports
} from "../../providers/offers/offers.ts";
import {
	requireSession,
	// psytogen:hook-imports
} from "../Auth/hooks.ts";
import { status as orderStatus } from "./services/status.ts";
// psytogen:imports

export function registerRoutes(app: FastifyInstance): void {
	app.route({
		method: "GET",
		url: "/order/status",
		onRequest: [requireSession],
		handler: handle(orderStatus),
	});
	// psytogen:routes
}
