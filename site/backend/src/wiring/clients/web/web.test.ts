import { createHash } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import { useRequestCaps } from "@psytogen/runtime";
import Fastify from "fastify";
import { createContext, type ServerBuild } from "react-router";
import { expect, test, vi } from "vitest";
import { testApp } from "../../../../test/server.ts";
import { NO_URL } from "../../../providers/offers/request.ts";
import {
	addressOf,
	IMMUTABLE,
	inlineHashes,
	isHashed,
	mountWeb,
	routerContext,
	serve,
} from "./web.ts";

vi.mock("vite", () => ({
	createServer: async () => ({
		middlewares: (
			request: IncomingMessage,
			response: ServerResponse,
			next: () => void,
		) => (request.url?.startsWith("/src/") ? response.end("a module") : next()),
		ssrLoadModule: async () => ({ entry: { module: {} } }),
		close: async () => {},
	}),
}));

function server(trustProxy = false) {
	const app = Fastify({ trustProxy });
	const seen: Request[] = [];
	const nonces: string[] = [];
	app.register(async (scope) =>
		serve(scope, async (request, nonce) => {
			seen.push(request);
			nonces.push(nonce);
			const headers = new Headers({ "content-type": "text/plain" });
			headers.append("set-cookie", "a=1");
			headers.append("set-cookie", "b=2");
			const { pathname } = new URL(request.url);
			const text = `${request.method} ${pathname} ${await request.text()}`;
			return {
				response: new Response(text, { status: 201, headers }),
				nonce,
			};
		}),
	);
	return { app, seen, nonces };
}

test("a page request reaches the handler as a Fetch request, its response copied back with every set-cookie", async () => {
	const { app, seen } = server();
	try {
		const response = await app.inject({
			method: "GET",
			url: "/cards/1?x=2",
			headers: { cookie: "session=one" },
		});
		expect(response.statusCode).toBe(201);
		expect(response.body).toBe("GET /cards/1 ");
		expect(response.headers["set-cookie"]).toEqual(["a=1", "b=2"]);
		expect(seen[0]?.headers.get("cookie")).toBe("session=one");
		expect(new URL(seen[0]?.url ?? "").search).toBe("?x=2");
	} finally {
		await app.close();
	}
});

test("a page is answered under a policy naming a fresh nonce, the one its handler was given", async () => {
	const { app, nonces } = server();
	try {
		const first = await app.inject({ method: "GET", url: "/cards/1" });
		const second = await app.inject({ method: "GET", url: "/cards/2" });
		expect(nonces).toHaveLength(2);
		expect(nonces[0]).not.toBe(nonces[1]);
		for (const [response, nonce] of [
			[first, nonces[0]],
			[second, nonces[1]],
		] as const) {
			expect(response.headers["content-security-policy"]).toContain(
				`script-src 'self' 'nonce-${nonce}';`,
			);
		}
	} finally {
		await app.close();
	}
});

test("the handler's request URL is the visitor's: the forwarded scheme and host when the proxy is trusted, the connection's when not", async () => {
	const forwarded = {
		"x-forwarded-proto": "https",
		"x-forwarded-host": "example.com",
	};
	for (const [trusted, origin] of [
		[true, "https://example.com"],
		[false, "http://localhost"],
	] as const) {
		const { app, seen } = server(trusted);
		try {
			await app.inject({ method: "GET", url: "/cards/1", headers: forwarded });
			expect(seen[0]?.url).toBe(`${origin}/cards/1`);
		} finally {
			await app.close();
		}
	}
});

test("a path beginning // is a path at the server's own host, never a host; a request naming no URL is answered 400 before any page is asked", async () => {
	const { app, seen } = server();
	try {
		for (const [url, named] of [
			["//", "http://localhost//"],
			["//evil.example/about?x=1", "http://localhost//evil.example/about?x=1"],
		] as const) {
			seen.length = 0;
			const response = await app.inject({ method: "GET", url });
			expect(response.statusCode, url).toBe(201);
			expect(seen[0]?.url, url).toBe(named);
		}
		seen.length = 0;
		const refused = await app.inject({
			method: "GET",
			url: "/about",
			headers: { host: "evil.example/admin" },
		});
		expect(refused.statusCode).toBe(400);
		expect(refused.body).toBe(NO_URL);
		expect(seen).toEqual([]);
	} finally {
		await app.close();
	}
});

test("a form posted to a page reaches the handler as it was sent", async () => {
	const { app } = server();
	try {
		const response = await app.inject({
			method: "POST",
			url: "/sign-up",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			payload: "email=a%40b.c&name=A",
		});
		expect(response.body).toBe("POST /sign-up email=a%40b.c&name=A");
	} finally {
		await app.close();
	}
});

test("the raw body stays in the provider's scope: outside it JSON is parsed and a form refused", async () => {
	vi.stubEnv("NODE_ENV", "development");
	const app = testApp();
	app.route({
		method: "POST",
		url: "/outside",
		handler: async (request) => ({ body: request.body }),
	});
	try {
		const json = await app.inject({
			method: "POST",
			url: "/outside",
			payload: { x: 1 },
		});
		expect(json.json()).toEqual({ body: { x: 1 } });
		const form = await app.inject({
			method: "POST",
			url: "/outside",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			payload: "x=1",
		});
		expect(form.statusCode).toBe(415);
	} finally {
		vi.unstubAllEnvs();
		await app.close();
	}
});

test("in development a file Vite answers is not counted against the address's cap, and a page it passes on is", async () => {
	vi.stubEnv("NODE_ENV", "development");
	vi.spyOn(process.stderr, "write").mockReturnValue(true);
	vi.spyOn(console, "error").mockReturnValue(undefined);
	useRequestCaps({
		address: 1,
		account: 1,
		window: "1 minute",
		follows: undefined,
		followTime: undefined,
	});
	const app = testApp();
	try {
		for (const [url, status] of [
			["/src/root.tsx", 200],
			["/src/root.tsx", 200],
			["/", 500],
			["/", 429],
			["/src/root.tsx", 200],
		] as const) {
			expect((await app.inject({ url })).statusCode, url).toBe(status);
		}
	} finally {
		useRequestCaps(undefined);
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		await app.close();
	}
});

function buildWith(module: Record<string, unknown>): ServerBuild {
	return { entry: { module } } as unknown as ServerBuild;
}

test("the loaders' context holds the caller, the session and the nonce under the build's own keys; another key reads nothing", () => {
	const callerContext = createContext<unknown>();
	const sessionContext = createContext<unknown>(null);
	const nonceContext = createContext<string>("");
	const caller = { me: () => "ada@example.com" };
	const context = routerContext(
		buildWith({ callerContext, sessionContext, nonceContext }),
		{
			caller,
			session: null,
		} as unknown as Parameters<typeof routerContext>[1],
		"n-1",
	);
	expect(context.get(callerContext)).toBe(caller);
	expect(context.get(sessionContext)).toBeNull();
	expect(context.get(nonceContext)).toBe("n-1");
	expect(() => context.get(createContext<unknown>())).toThrow();
});

test("a build whose entry exports no keys is refused, naming them", () => {
	expect(() =>
		routerContext(buildWith({}), {} as Parameters<typeof routerContext>[1]),
	).toThrow("exports no callerContext, sessionContext and nonceContext");
});

test("Vite is imported only in development, inside the provider, never at its top", () => {
	const source = readFileSync(new URL("./web.ts", import.meta.url), "utf8");
	expect(source).not.toMatch(/^import (?!type )[^;]*from "vite";$/m);
	expect(source).toContain('import("vite")');
	expect(source).toContain("cors: false");
});

test("a start without a build stops the server, naming pnpm build, under every NODE_ENV but development and test, a misspelt one among them", async () => {
	const client = mkdtempSync(join(tmpdir(), "client-"));
	vi.stubEnv("NODE_ENV", "prodution");
	const app = Fastify();
	try {
		mountWeb(app, client);
		await expect(app.ready()).rejects.toThrow(
			`${join(client, "build/server/index.js")} is absent: run pnpm build`,
		);
	} finally {
		vi.unstubAllEnvs();
		await app.close();
		rmSync(client, { recursive: true, force: true });
	}
});

test("a prerendered page is answered from its file by the pages' handler, under a policy naming its digests; any other path by the render", async () => {
	const assets = mkdtempSync(join(tmpdir(), "assets-"));
	mkdirSync(join(assets, "about"));
	writeFileSync(join(assets, "index.html"), "<p>home</p>");
	const about = "<p>about</p><script>start()</script>";
	writeFileSync(join(assets, "about", "index.html"), about);
	const app = Fastify();
	app.register(async (scope) => {
		await scope.register(fastifyStatic, {
			root: assets,
			wildcard: false,
			index: false,
		});
		serve(
			scope,
			async (request, nonce) => ({
				response: new Response(
					`${request.method} ${new URL(request.url).pathname}`,
				),
				nonce,
			}),
			new Map([
				["", []],
				["about", ["sha256-x"]],
			]),
		);
	});
	try {
		for (const url of ["/about", "/about?x=1"]) {
			const response = await app.inject({ url });
			expect(response.body, url).toBe(about);
			expect(response.headers["content-security-policy"], url).toContain(
				"script-src 'self' 'sha256-x';",
			);
		}
		expect((await app.inject({ url: "/" })).body).toBe("<p>home</p>");
		const posted = await app.inject({ method: "POST", url: "/about/" });
		expect(posted.body).toBe("POST /about/");
		for (const url of ["/orders/1", "/orders/1/", "/ORDERS/1"]) {
			expect((await app.inject({ url })).body, url).toBe(`GET ${url}`);
		}
	} finally {
		await app.close();
		rmSync(assets, { recursive: true, force: true });
	}
});

test("a page its render gave no nonce is read whole and answered under a policy naming each of its inline scripts and styles by its digest, and no nonce", async () => {
	const html = [
		"<html><head><style>p{}</style></head><body><p>open</p>",
		"<script>a()</script></body></html>",
	];
	const app = Fastify();
	app.register(async (scope) =>
		serve(scope, async () => ({
			response: new Response(
				new ReadableStream({
					start(controller) {
						for (const part of html) {
							controller.enqueue(new TextEncoder().encode(part));
						}
						controller.close();
					},
				}),
				{
					headers: {
						"content-type": "text/html",
						"cache-control": "public, s-maxage=300",
					},
				},
			),
			nonce: "",
		})),
	);
	try {
		const policies = new Set<string>();
		for (const url of ["/open", "/open"]) {
			const response = await app.inject({ url });
			expect(response.body).toBe(html.join(""));
			expect(response.headers["cache-control"]).toBe("public, s-maxage=300");
			const policy = String(response.headers["content-security-policy"]);
			expect(policy).not.toContain("nonce-");
			const hashes = inlineHashes(html.join(""));
			expect(hashes).toHaveLength(2);
			for (const hash of hashes) {
				expect(policy).toContain(`'${hash}'`);
			}
			policies.add(policy);
		}
		expect(policies.size).toBe(1);
	} finally {
		await app.close();
	}
});

test("addressOf: a prerendered page named with more slashes, in other letters' case or as its index.html is at its own address; its own address and any other path are not", () => {
	const pages = new Map(
		["", "about", "docs/threads", "Team"].map((page) => [
			page.toLowerCase(),
			page,
		]),
	);
	for (const [path, address] of [
		["/about/", "/about"],
		["/about//", "/about"],
		["//about", "/about"],
		["/ABOUT", "/about"],
		["/About/", "/about"],
		["/about/index.html", "/about"],
		["/about/INDEX.HTML/", "/about"],
		["/docs//threads", "/docs/threads"],
		["/docs/threads/", "/docs/threads"],
		["/Docs/Threads/index.html", "/docs/threads"],
		["/team", "/Team"],
		["/index.html", "/"],
		["//", "/"],
	] as const) {
		expect(addressOf(path, pages), path).toBe(address);
	}
	for (const path of [
		"/",
		"/about",
		"/Team",
		"/docs",
		"/orders/1/",
		"//evil.example/about/",
		"/ab%6Fut",
		"/about%2F",
		"/x/../about",
		"/about.data",
		"/about/_.data",
		"/about/index.htm",
	]) {
		expect(addressOf(path, pages), path).toBeUndefined();
	}
	const started = performance.now();
	expect(addressOf(`${"/".repeat(100_000)}x`, pages)).toBeUndefined();
	expect(performance.now() - started).toBeLessThan(1_000);
});

test("in production a prerendered page is sent from its file at its address alone: another form of the address, its index.html among them, is redirected there for good, its query kept, and the build's other files are sent as before", async () => {
	const client = mkdtempSync(join(tmpdir(), "client-"));
	const assets = join(client, "build/client");
	mkdirSync(join(client, "build/server"), { recursive: true });
	writeFileSync(join(client, "build/server/index.js"), "export default {};");
	mkdirSync(join(assets, "docs/threads"), { recursive: true });
	mkdirSync(join(assets, "assets"));
	writeFileSync(join(assets, "index.html"), "<p>home</p>");
	const threads = "<p>threads</p><script>start()</script>";
	writeFileSync(join(assets, "docs/threads/index.html"), threads);
	writeFileSync(join(assets, "assets/entry-abc123.js"), "go()");
	vi.stubEnv("NODE_ENV", "production");
	const app = Fastify();
	try {
		mountWeb(app, client, async () => ({}));
		await app.ready();
		for (const method of ["GET", "HEAD"] as const) {
			for (const [url, location] of [
				["/docs/threads/", "/docs/threads"],
				["//docs/threads", "/docs/threads"],
				["/DOCS/Threads", "/docs/threads"],
				["/docs/threads/index.html", "/docs/threads"],
				["/docs/threads/?x=1", "/docs/threads?x=1"],
				["/docs/threads/index.html?next=/a/", "/docs/threads?next=/a/"],
				["/index.html", "/"],
			] as const) {
				const response = await app.inject({ method, url });
				expect(response.statusCode, `${method} ${url}`).toBe(301);
				expect(response.headers.location, `${method} ${url}`).toBe(location);
				expect(response.headers["cache-control"]).toBe("public, max-age=0");
			}
		}
		for (const url of ["/docs/threads", "/docs/threads?x=1"]) {
			const response = await app.inject({ url });
			expect(response.statusCode, url).toBe(200);
			expect(response.body, url).toBe(threads);
			expect(response.headers["cache-control"], url).toBe("public, max-age=0");
			expect(response.headers["content-security-policy"], url).toContain(
				`'${inlineHashes(threads)[0]}'`,
			);
		}
		expect((await app.inject({ url: "/" })).body).toBe("<p>home</p>");
		const asset = await app.inject({ url: "/assets/entry-abc123.js" });
		expect(asset.body).toBe("go()");
		expect(asset.headers["cache-control"]).toBe(IMMUTABLE);
	} finally {
		vi.unstubAllEnvs();
		await app.close();
		rmSync(client, { recursive: true, force: true });
	}
});

test("inlineHashes: each inline script and style of a page by its digest, a script loaded from a file not", () => {
	const digest = (text: string) =>
		`sha256-${createHash("sha256").update(text).digest("base64")}`;
	expect(
		inlineHashes(
			'<script>a()</script><script type="module" src="/x.js"></script><style>p{}</style><script nonce="n">b()</script>',
		),
	).toEqual([digest("a()"), digest("p{}"), digest("b()")]);
});

test("isHashed: a file under the build's assets/ is hashed, any other not", () => {
	const assets = join(tmpdir(), "build", "client");
	expect(isHashed(assets, join(assets, "assets", "entry-abc123.js"))).toBe(
		true,
	);
	expect(isHashed(assets, join(assets, "index.html"))).toBe(false);
	expect(isHashed(assets, join(assets, "about", "index.html"))).toBe(false);
	expect(isHashed(assets, join(assets, "favicon.ico"))).toBe(false);
});
