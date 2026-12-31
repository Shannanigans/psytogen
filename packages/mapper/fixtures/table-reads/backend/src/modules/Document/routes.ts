import type { FastifyInstance } from "fastify";
import { handle } from "../../providers/offers/offers.ts";
import { passages as documentPassages } from "./services/passages.ts";

export function registerRoutes(app: FastifyInstance): void {
	app.route({
		method: "GET",
		url: "/passages",
		handler: handle(documentPassages),
	});
}
