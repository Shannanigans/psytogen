import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { appRouter } from "../../trpc/appRouter.ts";
import { BASE, IMMUTABLE, isPage, mountWeb, serveBuild } from "./web.ts";

const at = (path: string) => (BASE === "/" ? path : `${BASE}${path}`);

const INDEX = '<!doctype html><div id="root"></div>';
const HTML = { accept: "text/html,application/xhtml+xml" };
let dist: string;

beforeAll(() => {
	dist = mkdtempSync(join(tmpdir(), "dist-"));
	mkdirSync(join(dist, "assets"));
	writeFileSync(join(dist, "index.html"), INDEX);
	writeFileSync(join(dist, "assets", "main.js"), "console.log(1);\n");
});

afterAll(() => rmSync(dist, { recursive: true, force: true }));

function server() {
	const app = Fastify();
	mountWeb(app, dist);
	app.route({
		method: "GET",
		url: "/health",
		handler: async () => ({ ok: true }),
	});
	app.route({
		method: ["GET", "POST"],
		url: "/api/auth/*",
		handler: async () => ({ auth: true }),
	});
	app.register(fastifyTRPCPlugin, {
		prefix: "/trpc",
		trpcOptions: { router: appRouter },
	});
	return app;
}

describe("in production", () => {
	beforeAll(() => vi.stubEnv("NODE_ENV", "production"));
	afterAll(() => vi.unstubAllEnvs());

	test("a page's path answers index.html: the root and a deep link", async () => {
		const app = server();
		try {
			for (const url of [at("/"), at("/orders/o-1")]) {
				const response = await app.inject({ url, headers: HTML });
				expect(response.statusCode).toBe(200);
				expect(response.body).toBe(INDEX);
			}
		} finally {
			await app.close();
		}
	});

	test("a file of the build answers itself; a missing one under /assets/ is a 404", async () => {
		const app = server();
		try {
			const file = await app.inject({ url: at("/assets/main.js") });
			expect(file.statusCode).toBe(200);
			expect(file.body).toBe("console.log(1);\n");
			const missing = await app.inject({
				url: at("/assets/gone.js"),
				headers: HTML,
			});
			expect(missing.statusCode).toBe(404);
		} finally {
			await app.close();
		}
	});

	test("a file under /assets/ is sent as IMMUTABLE says; index.html for a page, max-age=0", async () => {
		const app = server();
		try {
			const file = await app.inject({ url: at("/assets/main.js") });
			expect(file.headers["cache-control"]).toBe(IMMUTABLE);
			const page = await app.inject({ url: at("/orders/o-1"), headers: HTML });
			expect(page.headers["cache-control"]).toBe("public, max-age=0");
		} finally {
			await app.close();
		}
	});

	test("/health, /trpc and /api/auth answer as without the provider, asked for HTML", async () => {
		const app = server();
		try {
			const health = await app.inject({ url: "/health", headers: HTML });
			expect(health.json()).toEqual({ ok: true });
			const trpc = await app.inject({ url: "/trpc/missing", headers: HTML });
			expect(trpc.statusCode).toBe(404);
			expect(trpc.json().error.data.code).toBe("NOT_FOUND");
			const auth = await app.inject({ url: "/api/auth/ok", headers: HTML });
			expect(auth.json()).toEqual({ auth: true });
		} finally {
			await app.close();
		}
	});

	test("two clients, one at / and one under /admin, each answer their own pages and files and neither /trpc, /api/ nor /mcp; with none at /, / is no page", async () => {
		const admin = mkdtempSync(join(tmpdir(), "dist-"));
		mkdirSync(join(admin, "assets"));
		writeFileSync(join(admin, "index.html"), "<p>admin</p>");
		writeFileSync(join(admin, "assets", "main.js"), "admin();\n");
		const app = Fastify();
		app.register(async (scope) => serveBuild(scope, dist));
		app.register(async (scope) => serveBuild(scope, admin), {
			prefix: "/admin",
		});
		const alone = Fastify();
		alone.register(async (scope) => serveBuild(scope, admin), {
			prefix: "/admin",
		});
		try {
			const root = await alone.inject({ url: "/", headers: HTML });
			expect(root.statusCode).toBe(404);
			for (const [url, body] of [
				["/", INDEX],
				["/orders/o-1", INDEX],
				["/administrator", INDEX],
				["/admin", "<p>admin</p>"],
				["/admin/orders/o-1", "<p>admin</p>"],
				["/assets/main.js", "console.log(1);\n"],
				["/admin/assets/main.js", "admin();\n"],
			] as const) {
				const response = await app.inject({ url, headers: HTML });
				expect([url, response.statusCode, response.body]).toEqual([
					url,
					200,
					body,
				]);
			}
			for (const url of ["/trpc/order.get", "/api/auth/ok", "/mcp"]) {
				const response = await app.inject({ url, headers: HTML });
				expect([url, response.statusCode]).toEqual([url, 404]);
			}
		} finally {
			await app.close();
			await alone.close();
			rmSync(admin, { recursive: true, force: true });
		}
	});

	test("a build without index.html stops the server, naming pnpm build", async () => {
		const app = Fastify();
		mountWeb(app, join(dist, "assets"));
		await expect(app.ready()).rejects.toThrow("run pnpm build");
		await app.close();
	});
});

test("only a GET or HEAD asking for HTML, outside the server's own paths, is a page", () => {
	expect(isPage("GET", "/orders/o-1", HTML.accept)).toBe(true);
	expect(isPage("HEAD", "/about", HTML.accept)).toBe(true);
	expect(isPage("POST", "/orders/o-1", HTML.accept)).toBe(false);
	expect(isPage("GET", "/orders/o-1", "application/json")).toBe(false);
	expect(isPage("GET", "/orders/o-1", undefined)).toBe(false);
	for (const url of ["/trpc", "/api/other", "/mcp", at("/assets/x.js")]) {
		expect(isPage("GET", url, HTML.accept)).toBe(false);
	}
});

test("under NODE_ENV=development or test it mounts nothing: Vite serves the client, and a test none", async () => {
	for (const mode of ["development", "test"]) {
		vi.stubEnv("NODE_ENV", mode);
		const app = Fastify();
		mountWeb(app, dist);
		try {
			const response = await app.inject({ url: at("/"), headers: HTML });
			expect(response.statusCode, mode).toBe(404);
		} finally {
			vi.unstubAllEnvs();
			await app.close();
		}
	}
});

test("under a misspelt NODE_ENV it serves the build, as in production", async () => {
	vi.stubEnv("NODE_ENV", "prodution");
	const app = Fastify();
	mountWeb(app, dist);
	try {
		const response = await app.inject({ url: at("/"), headers: HTML });
		expect(response.body).toBe(INDEX);
	} finally {
		vi.unstubAllEnvs();
		await app.close();
	}
});
