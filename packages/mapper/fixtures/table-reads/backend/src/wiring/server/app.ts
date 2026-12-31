import Fastify from "fastify";
import { registerRoutes as registerDocumentRoutes } from "../../modules/Document/routes.ts";

export function buildApp() {
	const app = Fastify();
	registerDocumentRoutes(app);
	return app;
}
