import type { FastifyInstance } from "fastify";
import { handle } from "../../providers/offers/offers.ts";
import { requireSession } from "./hooks.ts";
import { signOut as authSignOut } from "./services/signOut.ts";

export function registerRoutes(app: FastifyInstance): void {
	app.route({
		method: "DELETE",
		url: "/api/session",
		onRequest: [requireSession],
		handler: handle(authSignOut),
	});
}
