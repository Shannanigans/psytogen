import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { mountAuth } from "../../modules/Auth/handler.ts";
import { registerRoutes as registerAuthRoutes } from "../../modules/Auth/routes.ts";
import { registerRoutes as registerOrdersRoutes } from "../../modules/Orders/routes.ts";
import { health as systemHealth } from "../../modules/System/services/health.ts";
import { handle } from "../../providers/offers/offers.ts";
import { createContext } from "../../providers/procedures/trpc.ts";
import { mountMcp } from "../mcp/mcp.ts";
import { appRouter } from "../trpc/appRouter.ts";

export function buildApp(auth: {
	handler: (request: Request) => Promise<Response>;
}) {
	const settings = new Map([["mode", "fixture"]]);
	const app = Fastify({ logger: settings.get("mode") === "debug" });
	app.route({ method: "GET", url: "/health", handler: handle(systemHealth) });
	mountAuth(app, auth);
	registerAuthRoutes(app);
	registerOrdersRoutes(app);
	mountMcp(app);
	app.register(fastifyTRPCPlugin, {
		prefix: "/trpc",
		trpcOptions: { router: appRouter, createContext },
	});
	return app;
}
