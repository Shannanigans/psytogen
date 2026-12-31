import { type IncomingHttpHeaders, request } from "node:http";
import { memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
	type Act,
	actAsked,
	actsOf,
	moved,
	REASON_MOST,
	type Seen,
} from "./view-acts.js";
import { TEXT_MOST } from "./view-evals.js";
import { serveView, type ViewServer } from "./view-server.js";

const TOKEN = "fake-token-for-tests";

describe("an act's body, read whole before anything is written", () => {
	const SEEN = '"state":"held","head":"7"';
	test("end takes an id, the state and head the page showed and a reason, and resume the same but the reason, each a string, each key once", () => {
		expect(
			actAsked("end", `{"id":"A.b:1",${SEEN},"reason":"wrong order"}`),
		).toEqual({ id: "A.b:1", state: "held", head: 7, reason: "wrong order" });
		expect(actAsked("resume", `{"id":"A.b:1",${SEEN}}`)).toEqual({
			id: "A.b:1",
			state: "held",
			head: 7,
			reason: "",
		});
	});

	test("every other body is refused in one line", () => {
		const each = "end takes id and state and head and reason, each a string";
		const seen = "resume takes the state and head the page showed";
		for (const [name, body, line] of [
			["end", "id=A.b:1", `end takes a JSON object: ${each}`],
			["end", '["A.b:1"]', each],
			["end", "null", each],
			["end", `{"id":"A.b:1",${SEEN},"reason":"r","by":"user:x"}`, each],
			["end", `{"id":"A.b:1",${SEEN},"reason":3}`, each],
			["end", '{"id":"A.b:1","state":"held","head":7,"reason":"r"}', each],
			[
				"end",
				`{"id":"A.b:1",${SEEN},"reason":"a","reason":"b"}`,
				"end takes each key once",
			],
			[
				"resume",
				`{"id":"A.b:1","id":"A.b:2",${SEEN}}`,
				"resume takes each key once",
			],
			[
				"resume",
				`{"id":"A.b:1",${SEEN},"reason":"r"}`,
				"resume takes id and state and head, each a string",
			],
			["resume", `{"id":"",${SEEN}}`, "resume takes an instance's id"],
			["resume", `{"id":"A\\u0000b",${SEEN}}`, "resume takes an instance's id"],
			["resume", '{"id":"A.b:1"}', seen],
			["resume", '{"id":"A.b:1","state":"held"}', seen],
			["resume", '{"id":"A.b:1","state":"","head":"7"}', seen],
			["resume", '{"id":"A.b:1","state":"held","head":"07"}', seen],
			["resume", '{"id":"A.b:1","state":"held","head":"-1"}', seen],
			["resume", '{"id":"A.b:1","state":"held","head":"1e3"}', seen],
			[
				"end",
				`{"id":"A.b:1",${SEEN},"reason":"  "}`,
				"end takes a reason: why it is ended",
			],
			["end", `{"id":"A.b:1",${SEEN}}`, "end takes a reason: why it is ended"],
			[
				"end",
				JSON.stringify({
					id: "A.b:1",
					state: "held",
					head: "7",
					reason: "r".repeat(REASON_MOST + 1),
				}),
				`the reason takes at most ${REASON_MOST} characters`,
			],
			[
				"end",
				`{"id":"A.b:1",${SEEN},"reason":"a\\nb"}`,
				"the reason is one line",
			],
			[
				"end",
				`{"id":"A.b:1",${SEEN},"reason":"a\\u2028b"}`,
				"the reason is one line",
			],
		] as const) {
			expect(actAsked(name, body), body).toBe(line);
		}
	});

	test("an act whose row moved since the page read it, or has none, is refused in one line before anything is written; one standing as shown goes on", async () => {
		const asked = { id: "A.b:1", state: "held", head: 7, reason: "" };
		const at = (now: Seen | null | string) => ({ seen: async () => now });
		expect(await moved(at({ state: "held", head: 7 }), asked)).toBeUndefined();
		expect(await moved(at({ state: "held", head: 9 }), asked)).toBe(
			"A.b:1 moved since the page read it held at seq 7: it is held at seq 9; nothing written, read it again",
		);
		expect(await moved(at({ state: "running", head: 7 }), asked)).toBe(
			"A.b:1 moved since the page read it held at seq 7: it is running at seq 7; nothing written, read it again",
		);
		expect(await moved(at(null), asked)).toBe(
			"no instance is recorded at A.b:1",
		);
		expect(await moved(at("cannot read the journal: refused"), asked)).toBe(
			"cannot read the journal: refused",
		);
	});

	test("the acts a row offers: an end of any row the engine says is not over, a resume of a held one where the code lists a retry, and a case on any row of a flow an eval names", async () => {
		const retries = { "A.b": "role:admin" };
		const evaluated = new Set(["A.b"]);
		for (const [state, facts, listed, unlisted] of [
			["open", [], ["end"], ["end"]],
			[
				"waiting",
				[{ type: "wait_started", name: "go", kind: "signal" }],
				["end"],
				["end"],
			],
			[
				"held",
				[{ type: "flow_held", reason: "failures", failures: 5, error: "x" }],
				["end", "resume"],
				["end"],
			],
			["completed", [{ type: "flow_completed", result: null }], [], []],
			["failed", [{ type: "flow_failed", error: "x" }], [], []],
			["closed", [{ type: "flow_closed", to: "A.b:1#2" }], [], []],
		] as const) {
			const store = memoryStore();
			const [row] = await Effect.runPromise(
				Effect.andThen(
					store.append([
						{
							entityId: "A.b:1",
							facts: [
								{ type: "flow_started", flow: "A.b", input: {}, version: "1" },
								...facts,
							],
						},
					]),
					store.rows(["A.b:1"]),
				),
			);
			if (row === undefined) throw new Error("no row");
			expect([row.state, actsOf(row, retries, new Set())]).toEqual([
				state,
				listed,
			]);
			expect(actsOf(row, retries, evaluated)).toEqual([...listed, "case"]);
			expect(actsOf({ ...row, flow: "A.c" }, retries, evaluated)).toEqual(
				unlisted,
			);
		}
	});
});

type Asked = { status: number; headers: IncomingHttpHeaders; body: string };

let view: ViewServer;
const called: string[] = [];
let release: (() => void) | undefined;
const fake: Act = async (body) => {
	called.push(body);
	if (body.includes("slow"))
		await new Promise<void>((done) => {
			release = done;
		});
	return { status: 200, line: `done ${body}` };
};

const origin = () => `http://127.0.0.1:${view.port}`;

const OTHER = "http://127.0.0.1:3000";

const ask = (
	path: string,
	more: {
		method?: string;
		headers?: Record<string, string | string[]>;
		body?: string;
		drop?: readonly string[];
	} = {},
): Promise<Asked> =>
	new Promise((done, failed) => {
		const headers: Record<string, string | string[]> = {
			host: `127.0.0.1:${view.port}`,
			cookie: `psytogen-view-${view.port}=${TOKEN}`,
			origin: origin(),
			"sec-fetch-site": "same-origin",
			"content-type": "application/json",
			...more.headers,
		};
		for (const name of more.drop ?? []) delete headers[name];
		const req = request(
			{
				host: "127.0.0.1",
				port: view.port,
				path,
				method: more.method ?? "POST",
				headers,
			},
			(res) => {
				const chunks: Buffer[] = [];
				res.on("data", (chunk: Buffer) => chunks.push(chunk));
				res.on("end", () =>
					done({
						status: res.statusCode ?? 0,
						headers: res.headers,
						body: Buffer.concat(chunks).toString("utf8"),
					}),
				);
			},
		);
		req.on("error", failed);
		const method = more.method ?? "POST";
		req.end(method === "POST" ? (more.body ?? '{"id":"A.b:1"}') : undefined);
	});

const END = "/api/clean/act/end";

beforeAll(async () => {
	view = await serveView({
		key: "clean",
		page: "/nonexistent",
		reads: {},
		acts: { end: fake, resume: fake },
		port: 0,
		token: TOKEN,
	});
});

afterAll(() => view.close());

describe("the acts' route, POST /api/<project>/act/<name>", () => {
	test("offers names the acts; one asked from the page's own origin runs once with its body, its line answered as JSON", async () => {
		const offers = await ask("/api/clean/offers", { method: "GET" });
		expect(JSON.parse(offers.body).acts).toEqual(["end", "resume"]);
		called.length = 0;
		const got = await ask(END);
		expect([got.status, JSON.parse(got.body)]).toEqual([
			200,
			{ line: 'done {"id":"A.b:1"}' },
		]);
		expect(called).toEqual(['{"id":"A.b:1"}']);
		expect(
			(
				await ask(END, {
					headers: { "content-type": "application/json; charset=utf-8" },
				})
			).status,
		).toBe(200);
	});

	test("a page of another origin, a form, a missing cookie or a stray token runs nothing: each refused before the act, no CORS allowance", async () => {
		called.length = 0;
		const cases: [string, Parameters<typeof ask>[1], number][] = [
			["no Sec-Fetch-Site", { drop: ["sec-fetch-site"] }, 403],
			["same-site", { headers: { "sec-fetch-site": "same-site" } }, 403],
			["cross-site", { headers: { "sec-fetch-site": "cross-site" } }, 403],
			["typed address", { headers: { "sec-fetch-site": "none" } }, 403],
			["no Origin", { drop: ["origin"] }, 403],
			["another port", { headers: { origin: "http://127.0.0.1:3000" } }, 403],
			[
				"another port of this address, the cookie reaching it",
				{ headers: { origin: OTHER, "sec-fetch-site": "same-site" } },
				403,
			],
			[
				"another port of this address, as a form",
				{
					headers: {
						origin: OTHER,
						"sec-fetch-site": "same-site",
						"content-type": "text/plain",
					},
				},
				403,
			],
			[
				"localhost",
				{ headers: { origin: `http://localhost:${view.port}` } },
				403,
			],
			["null origin", { headers: { origin: "null" } }, 403],
			["two origins", { headers: { origin: [origin(), origin()] } }, 403],
			[
				"a form's type",
				{ headers: { "content-type": "application/x-www-form-urlencoded" } },
				415,
			],
			["text/plain", { headers: { "content-type": "text/plain" } }, 415],
			[
				"multipart",
				{ headers: { "content-type": "multipart/form-data; boundary=x" } },
				415,
			],
			["no type", { drop: ["content-type"] }, 415],
			["no cookie", { drop: ["cookie"] }, 403],
			[
				"another cookie",
				{ headers: { cookie: `psytogen-view-${view.port}=fake-other-token` } },
				403,
			],
			["another Host", { headers: { host: "127.0.0.1:1" } }, 421],
		];
		for (const [what, more, status] of cases) {
			const got = await ask(END, more);
			expect([what, got.status]).toEqual([what, status]);
			expect(got.headers["access-control-allow-origin"]).toBeUndefined();
		}
		const token = await ask(`${END}?token=${TOKEN}`);
		expect(token.status).toBe(403);
		const preflight = await ask(END, {
			method: "OPTIONS",
			headers: { "access-control-request-method": "POST" },
		});
		expect(preflight.status).toBe(405);
		expect(
			Object.keys(preflight.headers).filter((h) =>
				h.startsWith("access-control"),
			),
		).toEqual([]);
		expect(called).toEqual([]);
	});

	test("a page on another port of this address: the cookie reaches it, being same-site, but its reads and acts are refused at Sec-Fetch-Site and Origin; a cookie of the name it plants neither opens the door nor shuts it", async () => {
		called.length = 0;
		const read = await ask("/api/clean/offers", {
			method: "GET",
			headers: { origin: OTHER, "sec-fetch-site": "same-site" },
		});
		expect(read.status).toBe(403);
		const name = `psytogen-view-${view.port}`;
		const planted = await ask(END, {
			headers: { cookie: `${name}=planted` },
		});
		expect(planted.status).toBe(403);
		expect(called).toEqual([]);
		const beside = await ask(END, {
			headers: { cookie: `${name}=planted; ${name}=${TOKEN}` },
		});
		expect(beside.status).toBe(200);
		expect(called).toEqual(['{"id":"A.b:1"}']);
	});

	test("no act by GET or HEAD, and no POST but an act; an act no server holds, a second segment or a query is not found; an over-long body 413: none runs", async () => {
		called.length = 0;
		for (const method of ["GET", "HEAD"]) {
			const got = await ask(END, { method });
			expect([method, got.status, got.headers.allow]).toEqual([
				method,
				405,
				"POST",
			]);
		}
		const read = await ask("/api/clean/offers");
		expect([read.status, read.headers.allow]).toEqual([405, "GET, HEAD"]);
		for (const path of [
			"/api/clean/act/eval",
			`${END}/more`,
			`${END}?id=A.b:1`,
			"/api/clean/act",
		]) {
			expect([path, (await ask(path)).status]).toEqual([path, 404]);
		}
		const long = await ask(END, {
			body: `{"id":"${"x".repeat(TEXT_MOST)}"}`,
		});
		expect(long.status).toBe(413);
		expect(called).toEqual([]);
	});

	test("one act at a time: a second while the first runs is refused 409, the first answered after", async () => {
		called.length = 0;
		const first = ask(END, { body: '{"id":"slow"}' });
		while (release === undefined) await new Promise((r) => setTimeout(r, 5));
		const second = await ask(END);
		expect([second.status, JSON.parse(second.body)]).toEqual([
			409,
			{ line: "another act is running; ask again once it answers" },
		]);
		release();
		expect((await first).status).toBe(200);
		expect(called).toEqual(['{"id":"slow"}']);
	});
});
