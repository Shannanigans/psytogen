import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { appRouter } from "../trpc/appRouter.ts";

export function buildApp() {
	const app = Fastify();
	app.register(fastifyTRPCPlugin, {
		prefix: "/trpc",
		trpcOptions: { router: appRouter },
	});
	return app;
}
