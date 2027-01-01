import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import middie from "@fastify/middie";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
	createRequestHandler,
	type RouterContext,
	RouterContextProvider,
	type ServerBuild,
} from "react-router";
import type { ViteDevServer } from "vite";
import { contentSecurityPolicy } from "../../../providers/csp/csp.ts";
import { environment } from "../../../providers/env/env.ts";
import {
	headersOf,
	NO_URL,
	requestUrl,
	sendResponse,
} from "../../../providers/offers/request.ts";
import { contextFor, type PageContext } from "./caller.ts";

const CLIENT = fileURLToPath(
	new URL("../../../../../clients/web/", import.meta.url),
);

/**
 * `as string`: TypeScript resolves no specifier so written, and there is
 * nothing to resolve before the build.
 */
const SERVER_BUILD = () =>
	import("../../../../../clients/web/build/server/index.js" as string);

export type Pages = (
	request: Request,
	nonce: string,
	sent: FastifyRequest,
) => Promise<{ response: Response; nonce: string }>;

export type DrawRefusal = (
	status: number,
	wait: number | undefined,
) => string | Promise<string>;

declare module "fastify" {
	interface FastifyInstance {
		refusal?: { draw: DrawRefusal | undefined };
	}
}

function requestOf(
	request: FastifyRequest,
	url: URL,
	signal: AbortSignal,
): Request {
	const body = request.body;
	const bodyless =
		request.method === "GET" ||
		request.method === "HEAD" ||
		!Buffer.isBuffer(body);
	return new Request(url, {
		method: request.method,
		headers: headersOf(request.headers),
		signal,
		...(bodyless ? {} : { body: new Uint8Array(body) }),
	});
}

export function addressOf(
	path: string,
	pages: ReadonlyMap<string, string>,
): string | undefined {
	const segments = path
		.toLowerCase()
		.split("/")
		.filter((segment) => segment !== "");
	if (segments.at(-1) === "index.html") segments.pop();
	const page = pages.get(segments.join("/"));
	return page === undefined || `/${page}` === path ? undefined : `/${page}`;
}

export function serve(
	scope: FastifyInstance,
	pages: Pages,
	prerendered: ReadonlyMap<string, readonly string[]> = new Map(),
): void {
	scope.removeAllContentTypeParsers();
	scope.addContentTypeParser(
		"*",
		{ parseAs: "buffer" },
		(_request, body, done) => done(null, body),
	);
	const lower = new Map(
		[...prerendered.keys()].map((page) => [page.toLowerCase(), page]),
	);
	scope.setNotFoundHandler(async (request, reply) => {
		const url = requestUrl(request);
		if (url === undefined) return reply.code(400).send(NO_URL);
		const page = request.url.split("?")[0]?.slice(1) ?? "";
		const hashes = prerendered.get(page);
		const read = request.method === "GET" || request.method === "HEAD";
		if (read && hashes !== undefined) {
			reply.header(
				"content-security-policy",
				contentSecurityPolicy({ hashes }),
			);
			return reply.sendFile(page === "" ? "index.html" : `${page}/index.html`);
		}
		const address = read ? addressOf(`/${page}`, lower) : undefined;
		if (address !== undefined) {
			reply.header("cache-control", "public, max-age=0");
			return reply.redirect(
				`${address}${request.url.slice(page.length + 1)}`,
				301,
			);
		}
		const nonce = randomBytes(16).toString("base64");
		const controller = new AbortController();
		reply.raw.on("close", () => controller.abort());
		const rendered = await pages(
			requestOf(request, url, controller.signal),
			nonce,
			request,
		);
		if (rendered.nonce === "") {
			const html = await rendered.response.text();
			reply.header(
				"content-security-policy",
				contentSecurityPolicy({ hashes: inlineHashes(html) }),
			);
			return sendResponse(reply, rendered.response, html);
		}
		reply.header("content-security-policy", contentSecurityPolicy({ nonce }));
		return sendResponse(reply, rendered.response);
	});
}

function keysOf(build: ServerBuild) {
	const module = build.entry.module as {
		callerContext?: RouterContext<PageContext["caller"]>;
		sessionContext?: RouterContext<PageContext["session"]>;
		nonceContext?: RouterContext<string>;
	};
	if (
		module.callerContext === undefined ||
		module.sessionContext === undefined ||
		module.nonceContext === undefined
	) {
		throw new Error(
			"clients/web/src/entry.server.tsx exports no callerContext, sessionContext and nonceContext",
		);
	}
	return {
		callerContext: module.callerContext,
		sessionContext: module.sessionContext,
		nonceContext: module.nonceContext,
	};
}

export function routerContext(
	build: ServerBuild,
	page: PageContext,
	nonce = "",
): RouterContextProvider {
	const keys = keysOf(build);
	const context = new RouterContextProvider();
	context.set(keys.callerContext, page.caller);
	context.set(keys.sessionContext, page.session);
	context.set(keys.nonceContext, nonce);
	return context;
}

function pagesOf(
	build: () => Promise<ServerBuild>,
	mode: "development" | "production",
): Pages {
	return async (request, nonce, sent) => {
		const page = await contextFor(sent);
		const current = await build();
		const handle = createRequestHandler(current, mode);
		const context = routerContext(current, page, nonce);
		const response = await handle(request, context);
		return { response, nonce: context.get(keysOf(current).nonceContext) };
	};
}

function refusalsOf(build: () => Promise<ServerBuild>): DrawRefusal {
	return async (status, wait) => {
		const module = (await build()).entry.module as {
			refusalPage?: DrawRefusal;
		};
		if (module.refusalPage === undefined) {
			throw new Error(
				"clients/web/src/entry.server.tsx exports no refusalPage",
			);
		}
		return module.refusalPage(status, wait);
	};
}

/** Vite is imported here alone, so production needs no dev dependency. */
async function development(scope: FastifyInstance): Promise<Pages> {
	let started: Promise<ViteDevServer> | undefined;
	const vite = () => {
		started ??= import("vite").then(({ createServer }) =>
			createServer({
				root: CLIENT,
				server: {
					middlewareMode: true,
					cors: false,
					hmr: { server: scope.server },
				},
				appType: "custom",
			}),
		);
		return started;
	};
	await scope.register(middie);
	scope.use((request, response, next) => {
		vite().then((server) => server.middlewares(request, response, next), next);
	});
	scope.countPassedOn(scope);
	scope.addHook("onClose", async () => {
		if (started !== undefined) await (await started).close();
	});
	const build = async () =>
		(await (
			await vite()
		).ssrLoadModule("virtual:react-router/server-build")) as ServerBuild;
	if (scope.refusal) scope.refusal.draw = refusalsOf(build);
	return pagesOf(build, "development");
}

function prerendered(assets: string): string[] {
	return readdirSync(assets, { recursive: true, encoding: "utf8" })
		.map((file) => file.split("\\").join("/"))
		.filter((file) => file === "index.html" || file.endsWith("/index.html"))
		.map((file) => file.slice(0, -"index.html".length).replace(/\/$/, ""));
}

export const INLINE = /<(script|style)\b(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/\1>/g;

export function inlineHashes(html: string): string[] {
	return [...html.matchAll(INLINE)].map(
		(match) =>
			`sha256-${createHash("sha256")
				.update(match[2] ?? "")
				.digest("base64")}`,
	);
}

export const IMMUTABLE = "public, max-age=31536000, immutable";

export function isHashed(assets: string, path: string): boolean {
	return relative(assets, path).split(sep)[0] === "assets";
}

async function production(
	scope: FastifyInstance,
	client: string,
	load: () => Promise<unknown>,
): Promise<{ pages: Pages; prerendered: Map<string, string[]> }> {
	const entry = join(client, "build/server/index.js");
	if (!existsSync(entry)) {
		throw new Error(`${entry} is absent: run pnpm build`);
	}
	const build = (await load()) as ServerBuild;
	if (scope.refusal) scope.refusal.draw = refusalsOf(async () => build);
	const assets = join(client, "build/client");
	await scope.register(fastifyStatic, {
		root: assets,
		wildcard: false,
		index: false,
		globIgnore: ["**/index.html"],
		setHeaders: (reply, path) => {
			if (isHashed(assets, path)) reply.header("cache-control", IMMUTABLE);
		},
	});
	return {
		pages: pagesOf(async () => build, "production"),
		prerendered: new Map(
			prerendered(assets).map((page) => [
				page,
				inlineHashes(readFileSync(join(assets, page, "index.html"), "utf8")),
			]),
		),
	};
}

export function mountWeb(
	app: FastifyInstance,
	client = CLIENT,
	load: () => Promise<unknown> = SERVER_BUILD,
): void {
	const runs = environment();
	if (runs === "test") return;
	app.register(async (scope) => {
		if (runs === "production") {
			const { pages, prerendered } = await production(scope, client, load);
			serve(scope, pages, prerendered);
		} else {
			serve(scope, await development(scope));
		}
	});
}
