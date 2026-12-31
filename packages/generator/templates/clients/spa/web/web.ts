import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { environment } from "../../../providers/env/env.ts";

export const BASE: string = "{{base}}";

const PREFIX = BASE === "/" ? "" : BASE;

const DIST = fileURLToPath(
	new URL("../../../../../clients/{{client}}/dist/", import.meta.url),
);

const NOT_PAGES = ["/trpc", "/api/", "/mcp", `${PREFIX}/assets/`];

export function isPage(
	method: string,
	url: string,
	accept: string | undefined,
): boolean {
	return (
		(method === "GET" || method === "HEAD") &&
		(accept ?? "").includes("text/html") &&
		!NOT_PAGES.some((prefix) => url.startsWith(prefix))
	);
}

export const IMMUTABLE = "public, max-age=31536000, immutable";

export function isHashed(dist: string, path: string): boolean {
	return relative(dist, path).split(sep)[0] === "assets";
}

export async function serveBuild(
	scope: FastifyInstance,
	dist: string,
): Promise<void> {
	if (!existsSync(join(dist, "index.html"))) {
		throw new Error(`${join(dist, "index.html")} is absent: run pnpm build`);
	}
	await scope.register(fastifyStatic, {
		root: dist,
		wildcard: false,
		setHeaders: (reply, path) => {
			if (isHashed(dist, path)) reply.header("cache-control", IMMUTABLE);
		},
	});
	scope.setNotFoundHandler((request, reply) =>
		isPage(request.method, request.url, request.headers.accept)
			? reply.sendFile("index.html")
			: reply.code(404).send({
					message: `Route ${request.method}:${request.url} not found`,
					error: "Not Found",
					statusCode: 404,
				}),
	);
}

export function mountWeb(app: FastifyInstance, dist = DIST): void {
	if (environment() !== "production") return;
	app.register(async (scope) => serveBuild(scope, dist), { prefix: PREFIX });
}
