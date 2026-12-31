import { afterEach, expect, test } from "vitest";
import { TooManyRequests } from "./caps.js";
import {
	countArrival,
	countBatch,
	countedSessions,
	refuseOtherSites,
	useRequestCaps,
} from "./requests.js";

afterEach(() => useRequestCaps(undefined));

const ROUTE = { method: "GET", routeOptions: { url: "/orders" }, params: {} };

const from = (ip: string, cookie?: string) => ({
	...ROUTE,
	ip,
	headers: cookie === undefined ? {} : { cookie },
});

function counted(caps: Partial<Parameters<typeof countedSessions>[1]> = {}) {
	let clock = 0;
	let reads = 0;
	const sessions = countedSessions(
		{
			getSession: async (request: { readonly headers: object }) => {
				reads += 1;
				const id = (request.headers as { cookie?: string }).cookie;
				return id?.startsWith("user:") ? { user: { id } } : null;
			},
		},
		{
			address: 2,
			account: 3,
			window: "1 minute",
			follows: 2,
			followTime: "5 minutes",
			now: () => clock,
			...caps,
		},
	);
	const arrive = countArrival(sessions);
	const send = async (ip: string, cookie?: string, read = true) => {
		const request = from(ip, cookie);
		try {
			await arrive(request);
			if (read) await sessions.getSession(request);
			return 200;
		} catch (error) {
			if (error instanceof TooManyRequests) return 429;
			throw error;
		}
	};
	return {
		send,
		sessions,
		arrive,
		tick: (ms: number) => {
			clock += ms;
		},
		reads: () => reads,
	};
}

test("one asking the server's health is not counted, however many come; a project's own POST at that path is", async () => {
	const { arrive, send } = counted({ address: 1 });
	const health = (method: string) =>
		arrive({ ...from("192.0.2.9"), method, routeOptions: { url: "/health" } });
	for (const method of ["GET", "HEAD", "GET"]) await health(method);
	expect(await send("192.0.2.9")).toBe(200);
	await expect(health("POST")).rejects.toBeInstanceOf(TooManyRequests);
	await health("GET");
});

test("an account is counted for itself and never against the address it shares, nor held by that address's count; past its own cap it is refused from any address, until the window ends", async () => {
	const { send, tick } = counted();
	for (const user of ["user:a", "user:b"])
		for (let each = 0; each < 3; each += 1)
			expect(await send("192.0.2.1", user)).toBe(200);
	expect(await send("192.0.2.2", "user:a")).toBe(429);
	expect(await send("192.0.2.1")).toBe(200);
	expect(await send("192.0.2.1")).toBe(200);
	expect(await send("192.0.2.1")).toBe(429);
	expect(await send("192.0.2.1", "user:c")).toBe(200);
	tick(60_000);
	expect(await send("192.0.2.2", "user:a")).toBe(200);
	expect(await send("192.0.2.1")).toBe(200);
});

test("the count reads a session only past the address's cap and for a request that carries a credential: one that is nobody's is refused, on a route that reads none too", async () => {
	const { send, reads } = counted();
	expect(await send("192.0.2.1", "nobody", false)).toBe(200);
	expect(await send("192.0.2.1", undefined, false)).toBe(200);
	expect(await send("192.0.2.1", undefined, false)).toBe(429);
	expect(reads()).toBe(0);
	expect(await send("192.0.2.1", "nobody", false)).toBe(429);
	expect(await send("192.0.2.1", "user:a", false)).toBe(200);
	expect(reads()).toBe(2);
});

test("a body that is a list counts each of its items, against whoever sent it", async () => {
	const { send, sessions, arrive } = counted();
	const batch = countBatch(sessions);
	const request = { ...from("192.0.2.1", "user:a"), body: [{}, {}, {}] };
	await arrive(request);
	await sessions.getSession(request);
	await batch(request);
	expect(await send("192.0.2.1", "user:a")).toBe(429);
	expect(await send("192.0.2.1", "user:b")).toBe(200);
});

test("an address past its cap has as many sessions read that let nobody in as its cap, an account past its own among them, and is then refused with none read", async () => {
	for (const [who, reads] of [
		["nobody", 2 + 2],
		["user:a", 3 + 2 + 2],
	] as const) {
		const past = counted();
		for (let each = 0; each < 20; each += 1) await past.send("192.0.2.1", who);
		await past.send("192.0.2.1", who, false);
		expect(past.reads(), who).toBe(reads);
		expect(await past.send("192.0.2.1", "user:b"), who).toBe(429);
		expect(await past.send("192.0.2.2", "user:b"), who).toBe(200);
	}
});

test("a batch that would pass the cap is refused whole and not counted", async () => {
	const { sessions, send } = counted();
	const request = from("192.0.2.1");
	await expect(sessions.count(request, 3)).rejects.toMatchObject({
		statusCode: 429,
		message:
			"too many requests came from your network without signing in; next: send fewer calls in one request",
		cause: expect.objectContaining({
			message: expect.stringContaining(
				"ADDRESS_REQUESTS in backend/src/wiring/server/app.ts",
			),
		}),
	});
	expect(await send("192.0.2.1")).toBe(200);
});

test("a cap of undefined counts nothing", async () => {
	const { send } = counted();
	useRequestCaps({
		address: undefined,
		account: 0,
		window: undefined,
		follows: undefined,
		followTime: undefined,
	});
	for (let each = 0; each < 4; each += 1)
		expect(await send("192.0.2.4")).toBe(200);
	expect(await send("192.0.2.4", "user:b")).toBe(429);
});

test("a typed call from another origin is refused unless the project trusts that origin", async () => {
	const refuse = refuseOtherSites((origin) => origin === "https://ours.test");
	const typed = (origin?: string) =>
		refuse({
			routeOptions: { url: "/trpc/:path" },
			headers: { "sec-fetch-site": "cross-site", origin },
		});
	await expect(typed()).rejects.toMatchObject({ statusCode: 403 });
	await expect(typed("https://evil.test")).rejects.toMatchObject({
		statusCode: 403,
	});
	await expect(typed("https://ours.test")).resolves.toBeUndefined();
});

test("an account holds its cap of follows open from whatever address, apart from an address's own; one more is refused and holds nothing, and a follow given back, however often, frees one place", async () => {
	const { sessions } = counted({ account: 99 });
	const hold = async (ip: string, cookie?: string) => {
		const request = from(ip, cookie);
		await sessions.getSession(request);
		return sessions.hold(request);
	};
	const first = await hold("192.0.2.1", "user:a");
	expect(first.time).toBe("5 minutes");
	await hold("192.0.2.2", "user:a");
	for (let each = 0; each < 3; each += 1)
		await expect(hold("192.0.2.3", "user:a")).rejects.toMatchObject({
			statusCode: 429,
			wait: undefined,
			message: expect.stringMatching(
				/^your account has 2 live pages and downloads open, and no more are taken at once; next: close a page, or let a download end$/,
			),
		});
	await hold("192.0.2.1");
	await hold("192.0.2.1", "nobody");
	await expect(hold("192.0.2.1")).rejects.toMatchObject({
		message: expect.stringMatching(/^your network, without signing in, has/),
	});
	await hold("192.0.2.1", "user:b");
	first.release();
	first.release();
	await hold("192.0.2.1", "user:a");
	await expect(hold("192.0.2.1", "user:a")).rejects.toMatchObject({
		statusCode: 429,
	});
});
