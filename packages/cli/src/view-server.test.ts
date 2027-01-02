import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { type IncomingHttpHeaders, request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { serialiseCheckOutput } from "@psytogen/mapper";
import {
	ARRANGEMENTS,
	ASSETS,
	CONNECTORS,
	connectorPath,
	flowsOf,
	mapModel,
	placeMap,
	routeMap,
	THEME_PROPERTIES,
	WRITTEN_PAGE,
} from "@psytogen/observatory/model";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { runPipeline } from "./pipeline.js";
import { COALESCE_MS } from "./remaps.js";
import { run } from "./run.js";
import { themeCss } from "./themes.js";
import {
	OBSERVATORY,
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "./view-reads.js";
import { OPENER_MS, serveView, type ViewServer } from "./view-server.js";

const CLEAN = fileURLToPath(new URL("../fixtures/clean/", import.meta.url));
const TOKEN = "fake-token-for-tests";
const PROPERTIES = ["--ground", "--text", "--font", "--glow"];
const HOSTILE = [
	"@import url(https://x.example/a.css);",
	":root {",
	"\t--ground: color-mix(in oklab, #0b0d10 40%, transparent);",
	'\t--font: "Inter Tight", -apple-system, sans-serif;',
	"\t--other: red;",
	"}",
	"body { --text: #fff; background: red; }",
	'body { --ground: url(https://x.example/i.png); --ground: image-set("https://x.example/i.png" 1x); --ground: \\66 oo; }',
	':root { --text: red</style><script>; --text: "unclosed; --text: a\u0007b; --text: rgb(0 0 0; --text: src(x); }',
	':root { --glow: drop-shadow(0 1px 1.5px rgba(10, 60, 100, 0.22)); --glow: drop-shadow(0 0 3px url(//x/i)); --glow: drop-shadow(0 0 3px "x"); --glow: drop-shadow(0 0 3px image-set("x" 1x)); }',
].join("\n");

let dir: string;
let root: string;
let page: string;
let view: ViewServer;
let fire: (file: string) => void = () => undefined;
let fail: (error: unknown) => void = () => undefined;

type Asked = { status: number; headers: IncomingHttpHeaders; body: string };

const ask = (
	path: string,
	more: { method?: string; headers?: Record<string, string> } = {},
	port = view.port,
): Promise<Asked> =>
	new Promise((done, failed) => {
		const req = request(
			{
				host: "127.0.0.1",
				port,
				path,
				method: more.method ?? "GET",
				headers: {
					host: `127.0.0.1:${port}`,
					cookie: `psytogen-view-${port}=${TOKEN}`,
					...more.headers,
				},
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
		req.end();
	});

const raw = (text: string): Promise<string> =>
	new Promise((done, failed) => {
		const socket = connect({ host: "127.0.0.1", port: view.port });
		const chunks: Buffer[] = [];
		socket.on("data", (chunk) => chunks.push(chunk));
		socket.on("end", () => done(Buffer.concat(chunks).toString("latin1")));
		socket.on("error", failed);
		socket.write(text);
	});

const listen = async () => {
	const said: string[] = [];
	let headers: IncomingHttpHeaders = {};
	const req = request({
		host: "127.0.0.1",
		port: view.port,
		path: "/api/clean/events",
		headers: {
			host: `127.0.0.1:${view.port}`,
			cookie: `psytogen-view-${view.port}=${TOKEN}`,
		},
	});
	await new Promise<void>((opened) => {
		req.on("response", (res) => {
			headers = res.headers;
			res.on("data", (chunk: Buffer) => {
				said.push(chunk.toString("utf8"));
				opened();
			});
		});
		req.end();
	});
	return {
		headers,
		count: (event: string) => said.join("").split(event).length - 1,
		close: () => req.destroy(),
	};
};

const POLICY = {
	"content-security-policy":
		"default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
	"x-content-type-options": "nosniff",
	"cross-origin-resource-policy": "same-origin",
	"referrer-policy": "no-referrer",
	"cache-control": "no-store",
};

const guarded = (headers: IncomingHttpHeaders) => {
	for (const [name, value] of Object.entries(POLICY)) {
		expect([name, headers[name]]).toEqual([name, value]);
	}
	expect(
		Object.keys(headers).filter((h) => h.startsWith("access-control-")),
	).toEqual([]);
};

beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), "psytogen-view-server-"));
	page = join(dir, "page");
	mkdirSync(join(page, ASSETS), { recursive: true });
	writeFileSync(join(page, "index.html"), "<!doctype html><title>page</title>");
	writeFileSync(join(page, ASSETS, "app.js"), "export {};\n");
	writeFileSync(join(page, ASSETS, "notes.txt"), "no type the table names\n");
	writeFileSync(join(dir, "secret.js"), "outside the page\n");
	symlinkSync(join(dir, "secret.js"), join(page, ASSETS, "escape.js"));
	root = join(dir, "project");
	cpSync(CLEAN, root, { recursive: true });
	const home = join(dir, "home");
	const user = join(home, ".config", "psytogen", "themes");
	const psytogen = join(dir, "psytogen-themes");
	const project = join(root, ".psytogen", "themes");
	for (const d of [user, psytogen, project]) mkdirSync(d, { recursive: true });
	writeFileSync(join(home, ".config", "psytogen", "live.env"), "KEY=fake\n");
	symlinkSync(
		join(home, ".config", "psytogen", "live.env"),
		join(user, "linked.css"),
	);
	writeFileSync(join(user, "Upper.css"), ":root { --text: #000; }");
	writeFileSync(join(user, "notes.txt"), ":root { --text: #000; }");
	writeFileSync(join(psytogen, "a-dark.css"), ":root { --ground: #000; }");
	writeFileSync(join(psytogen, "a-light.css"), ":root { --ground: #fff; }");
	writeFileSync(join(user, "a-dark.css"), ":root { --ground: #111; }");
	writeFileSync(join(user, "mine.css"), ":root { --text: #eee; }");
	writeFileSync(join(project, "a-dark.css"), ":root { --ground: #222; }");
	writeFileSync(join(project, "hostile.css"), HOSTILE);
	view = await startView({
		root,
		options: {},
		page,
		home,
		psytogen,
		properties: PROPERTIES,
		port: 0,
		token: TOKEN,
		watch: (_root, listener, failed) => {
			fire = (file) => listener(file);
			fail = failed;
			return { close: () => undefined };
		},
	});
}, 60_000);

afterAll(async () => {
	await view?.close();
	rmSync(dir, { recursive: true, force: true });
});

const REFUSED: {
	name: string;
	path: string;
	headers?: Record<string, string>;
	status: number;
}[] = [
	{
		name: "another Host: a name rebound to 127.0.0.1",
		path: "/clean/map",
		headers: { host: "rebound.example:PORT" },
		status: 421,
	},
	{
		name: "another Host: another port",
		path: "/clean/map",
		headers: { host: "127.0.0.1:1" },
		status: 421,
	},
	{
		name: "no token",
		path: "/clean/map",
		headers: { cookie: "" },
		status: 403,
	},
	{
		name: "a wrong token",
		path: "/api/clean/check",
		headers: { cookie: "psytogen-view-PORT=wrong" },
		status: 403,
	},
	{
		name: "the token under another port's cookie",
		path: "/api/clean/check",
		headers: { cookie: `psytogen-view-1=${TOKEN}` },
		status: 403,
	},
	{
		name: "a wrong token in the address",
		path: "/?token=wrong",
		headers: { cookie: "" },
		status: 403,
	},
	{
		name: "a cross-site request",
		path: "/api/clean/check",
		headers: { "sec-fetch-site": "cross-site" },
		status: 403,
	},
	{
		name: "a same-site request, another port of 127.0.0.1",
		path: "/api/clean/check",
		headers: { "sec-fetch-site": "same-site" },
		status: 403,
	},
	{
		name: "the root without the run's cookie",
		path: "/api/clean/root",
		headers: { cookie: "" },
		status: 403,
	},
	{
		name: "the root asked from another site",
		path: "/api/clean/root",
		headers: { "sec-fetch-site": "cross-site" },
		status: 403,
	},
	{
		name: "the root asked from another port of 127.0.0.1",
		path: "/api/clean/root",
		headers: { "sec-fetch-site": "same-site" },
		status: 403,
	},
	{ name: "another project's key: a screen", path: "/other/map", status: 404 },
	{
		name: "another project's key: a read",
		path: "/api/other/check",
		status: 404,
	},
	{
		name: "a read the table does not hold: an object's own name",
		path: "/api/clean/constructor",
		status: 404,
	},
	{
		name: "a theme named with .. and /",
		path: "/api/clean/theme/..%2Flive.env",
		status: 404,
	},
	{ name: "a theme not .css", path: "/api/clean/theme/notes.txt", status: 404 },
	{
		name: "a theme outside the three: a link",
		path: "/api/clean/theme/linked.css",
		status: 404,
	},
	{
		name: "a theme not in the name's form",
		path: "/api/clean/theme/Upper.css",
		status: 404,
	},
	{
		name: "a path out of the page: a link",
		path: `/${ASSETS}/escape.js`,
		status: 404,
	},
	{
		name: "a file of a type the table does not name",
		path: `/${ASSETS}/notes.txt`,
		status: 404,
	},
];

describe("psytogen view's server: the registered cases", () => {
	test.each(REFUSED.map((row) => [row.name, row] as const))(
		"%s",
		async (_name, row) => {
			const headers = Object.fromEntries(
				Object.entries(row.headers ?? {}).map(([name, value]) => [
					name,
					value.replace("PORT", String(view.port)),
				]),
			);
			const asked = await ask(row.path, { headers });
			expect([asked.status, asked.body.includes(TOKEN)]).toEqual([
				row.status,
				false,
			]);
			guarded(asked.headers);
		},
	);

	test("the listening address: 127.0.0.1 alone", () => {
		expect(view.url).toBe(`http://127.0.0.1:${view.port}/?token=${TOKEN}`);
	});

	test("the address's token exchanged for an HttpOnly, SameSite=Strict cookie and the address redirected without it; / to the map; every screen the page's index.html", async () => {
		const exchanged = await ask(`/?token=${TOKEN}`, {
			headers: { cookie: "", "sec-fetch-site": "none" },
		});
		expect([
			exchanged.status,
			exchanged.headers.location,
			exchanged.headers["set-cookie"],
		]).toEqual([
			303,
			"/",
			[
				`psytogen-view-${view.port}=${TOKEN}; HttpOnly; SameSite=Strict; Path=/`,
			],
		]);
		const home = await ask("/");
		expect([home.status, home.headers.location]).toEqual([302, "/clean/map"]);
		for (const screen of [
			"/clean/map",
			"/clean/flows/Order.fulfil",
			"/clean",
		]) {
			const drawn = await ask(screen, {
				headers: { "sec-fetch-site": "same-origin" },
			});
			expect([drawn.status, drawn.headers["content-type"], drawn.body]).toEqual(
				[200, "text/html; charset=utf-8", "<!doctype html><title>page</title>"],
			);
		}
	});

	test("the opener's token opens the page once: exchanged for the run's cookie, then 403, the run's own token unspent", async () => {
		const opener = new URL(view.opener());
		const given = opener.searchParams.get("token") ?? "";
		const once = await ask(`/?${opener.searchParams}`, {
			headers: { cookie: "", "sec-fetch-site": "none" },
		});
		const again = await ask(`/?${opener.searchParams}`, {
			headers: { cookie: "", "sec-fetch-site": "none" },
		});
		expect([
			opener.origin,
			given === TOKEN,
			given.length,
			once.status,
			once.headers["set-cookie"],
			again.status,
			(await ask(`/?token=${TOKEN}`, { headers: { cookie: "" } })).status,
		]).toEqual([
			`http://127.0.0.1:${view.port}`,
			false,
			43,
			303,
			[
				`psytogen-view-${view.port}=${TOKEN}; HttpOnly; SameSite=Strict; Path=/`,
			],
			403,
			303,
		]);
	});

	test("an opener unused for OPENER_MS is refused; two asking with one opener at once, one is let in", async () => {
		let clock = 0;
		const timed = await serveView({
			key: "clean",
			page,
			reads: {},
			port: 0,
			token: TOKEN,
			now: () => clock,
		});
		try {
			const open = (opener: string) =>
				ask(
					`/?${new URL(opener).searchParams}`,
					{ headers: { cookie: "" } },
					timed.port,
				);
			const late = timed.opener();
			const kept = timed.opener();
			clock = OPENER_MS;
			const inTime = (await open(kept)).status;
			clock = OPENER_MS + 1;
			const tooLate = (await open(late)).status;
			const raced = timed.opener();
			const both = await Promise.all([open(raced), open(raced)]);
			expect([
				inTime,
				tooLate,
				both.map((a) => a.status).sort(),
				(await open(timed.opener())).status,
			]).toEqual([303, 403, [303, 403], 303]);
		} finally {
			await timed.close();
		}
	});

	test("psytogen view on a port another server holds: one line saying so and naming --port, exit 2, nothing on stdout", async () => {
		let stdout = "";
		let stderr = "";
		const code = await run(["view", CLEAN, "--port", String(view.port)], {
			stdout: { write: (text: string) => (stdout += text) },
			stderr: { write: (text: string) => (stderr += text) },
			cwd: CLEAN,
			env: {},
		});
		expect([code, stdout, stderr]).toEqual([
			2,
			"",
			`psytogen: view: port ${view.port} on 127.0.0.1 is taken; name another with --port\n`,
		]);
	});

	test("map: the model and its placement in an arrangement, then its connectors' paths in a style and what layoutProblems finds, of one mapping; anything else not found", async () => {
		const mapped = await runPipeline(root);
		const model = mapModel(mapped.manifest, mapped.output);
		for (const arrangement of ARRANGEMENTS) {
			const placed = JSON.parse(
				(await ask(`/api/clean/map/${arrangement}`)).body,
			);
			const layout = routeMap(model, placeMap(model, arrangement));
			expect(placed).toEqual({
				mapped: expect.any(Number),
				model: JSON.parse(JSON.stringify(model)),
				placement: JSON.parse(JSON.stringify(placeMap(model, arrangement))),
			});
			for (const { style } of CONNECTORS.styles) {
				const routed = JSON.parse(
					(await ask(`/api/clean/map/${arrangement}/${style}`)).body,
				);
				expect(routed).toEqual({
					mapped: placed.mapped,
					paths: layout.routes.map((r) => ({
						id: r.id,
						path: JSON.parse(JSON.stringify(connectorPath(r, style))),
					})),
					connectors: model.connectors.length,
					found: [],
				});
			}
		}
		for (const path of [
			"/api/clean/map",
			"/api/clean/map/grid",
			"/api/clean/map/bands/dotted",
			"/api/clean/map/bands/rounded/more",
		])
			expect([path, (await ask(path)).status]).toEqual([path, 404]);
	});

	test("a token from a former run: 403, each run minting its own", async () => {
		const reads = {};
		const former = await serveView({ key: "clean", page, reads, port: 0 });
		const token = former.token;
		await former.close();
		const next = await serveView({ key: "clean", page, reads, port: 0 });
		try {
			const asked = await ask(
				"/clean/map",
				{ headers: { cookie: `psytogen-view-${next.port}=${token}` } },
				next.port,
			);
			expect([asked.status, next.token === token, next.token.length]).toEqual([
				403,
				false,
				43,
			]);
		} finally {
			await next.close();
		}
	});

	test("a project key that cannot head an address, empty or the page's files' own, refused at the start", async () => {
		for (const key of ["", ASSETS]) {
			await expect(
				serveView({ key, page, reads: {}, port: 0 }),
			).rejects.toThrow(`the project key "${key}" cannot head an address`);
		}
	});

	test("GET and HEAD for every read: PUT, DELETE and OPTIONS 405 with Allow, and POST from the page's own origin 405 but for an act, on every route the table holds, offers' reads among them, with no database an eval's run and accept alone offered; each answer guarded", async () => {
		const offers = await ask("/api/clean/offers");
		expect(JSON.parse(offers.body)).toEqual({
			reads: [
				"offers",
				"map",
				"flows",
				"flow",
				"changes",
				"coverage",
				"check",
				"root",
				"worktrees",
				"themes",
				"theme",
				"flowCounts",
				"statePage",
				"comingUp",
				"latestFacts",
				"endedPage",
				"endedCount",
				"heldCounts",
				"dueCounts",
				"instance",
				"children",
				"familyFacts",
				"actsOn",
				"history",
				"flowsAt",
				"inbox",
				"deploy",
				"database",
				"versions",
				"plan",
				"drift",
				"migrate",
				"reprice",
				"refold",
				"acting",
				"users",
				"agents",
				"evals",
				"eval",
				"evalRuns",
				"events",
			],
			acts: ["run", "accept", "stop"],
			by: null,
		});
		const addresses = [
			"/",
			"/clean/map",
			`/${ASSETS}/app.js`,
			...(JSON.parse(offers.body).reads as string[]).map(
				(read) =>
					`/api/clean/${read}${read === "theme" ? "/a-dark.css" : read === "map" || read === "changes" ? "/bands" : read === "flow" ? "/Clean.none" : read === "instance" || read === "children" || read === "familyFacts" || read === "actsOn" || read === "history" ? "?id=Clean.none" : read === "inbox" ? "?party=user%3Au-1" : read === "flowsAt" ? "?parties=%5B%22agent%3Aa%22%5D" : read === "eval" || read === "evalRuns" ? "?name=Clean.none" : read === "migrate" ? "?target=Clean.none" : ""}`,
			),
		];
		for (const address of addresses) {
			const got = await ask(address, { method: "HEAD" });
			expect([
				address,
				address.endsWith("/Clean.none") ? got.status === 404 : got.status < 400,
			]).toEqual([address, true]);
			guarded(got.headers);
			for (const method of ["PUT", "DELETE", "OPTIONS"]) {
				const asked = await ask(address, { method });
				expect([address, method, asked.status, asked.headers.allow]).toEqual([
					address,
					method,
					405,
					"GET, HEAD, POST",
				]);
				guarded(asked.headers);
			}
			const posted = await ask(address, {
				method: "POST",
				headers: {
					origin: `http://127.0.0.1:${view.port}`,
					"sec-fetch-site": "same-origin",
					"content-type": "application/json",
				},
			});
			expect([address, posted.status, posted.headers.allow]).toEqual([
				address,
				405,
				"GET, HEAD",
			]);
			guarded(posted.headers);
		}
	}, 60_000);

	test("a request Node cannot parse, and an address the server cannot, answered with the headers", async () => {
		const long = await raw(
			`GET /${"a".repeat(20_000)} HTTP/1.1\r\nhost: 127.0.0.1:${view.port}\r\n\r\n`,
		);
		const unparsed = await raw(
			`GET http://[ HTTP/1.1\r\nhost: 127.0.0.1:${view.port}\r\ncookie: psytogen-view-${view.port}=${TOKEN}\r\nconnection: close\r\n\r\n`,
		);
		expect([long.split("\r\n")[0], unparsed.split("\r\n")[0]]).toEqual([
			"HTTP/1.1 431 Request Header Fields Too Large",
			"HTTP/1.1 400 Bad Request",
		]);
		for (const answered of [long, unparsed]) {
			for (const [name, value] of Object.entries(POLICY)) {
				expect(answered).toContain(`${name}: ${value}\r\n`);
			}
		}
	});

	test("two Host headers, the bound address first: 421", async () => {
		const twice = await raw(
			`GET /api/clean/check HTTP/1.1\r\nhost: 127.0.0.1:${view.port}\r\nhost: rebound.example:${view.port}\r\ncookie: psytogen-view-${view.port}=${TOKEN}\r\nconnection: close\r\n\r\n`,
		);
		expect(twice.split("\r\n")[0]).toBe("HTTP/1.1 421 Misdirected Request");
	});

	test("flows: every flow's row of one mapping, none here; flow: a name no flow has, none, or a second segment not found", async () => {
		const mapped = await runPipeline(root);
		expect(flowsOf(mapped.manifest)).toEqual([]);
		const listed = await ask("/api/clean/flows");
		expect([listed.headers["content-type"], JSON.parse(listed.body)]).toEqual([
			"application/json; charset=utf-8",
			{ mapped: expect.any(Number), flows: [] },
		]);
		for (const path of [
			"/api/clean/flows/more",
			"/api/clean/flow",
			"/api/clean/flow/Clean.none",
			"/api/clean/flow/constructor",
			"/api/clean/flow/Order.fulfil/rounded",
		])
			expect([path, (await ask(path)).status]).toEqual([path, 404]);
	});

	test("root: the tree's absolute root, behind the reads' door; a further part, a worktree not listed, not of the id's form or given twice not found", async () => {
		const asked = await ask("/api/clean/root");
		expect([asked.status, JSON.parse(asked.body)]).toEqual([
			200,
			{ root, shown: root },
		]);
		const id = "0123456789abcdef";
		for (const path of [
			"/api/clean/root/more",
			`/api/clean/root?worktree=${id}`,
			"/api/clean/root?worktree=..%2F",
			`/api/clean/root?worktree=${id}&worktree=${id}`,
		])
			expect((await ask(path)).status, path).toBe(404);
	});

	test("check: the project's check output as check --format json prints it", async () => {
		const asked = await ask("/api/clean/check");
		expect([asked.headers["content-type"], asked.body]).toEqual([
			"application/json; charset=utf-8",
			serialiseCheckOutput((await runPipeline(root)).output),
		]);
	});

	test("themes: each file of the three places in the name's form, a name once from the nearest place", async () => {
		const listed = await ask("/api/clean/themes");
		expect(JSON.parse(listed.body)).toEqual([
			{ name: "a-dark.css", place: "project" },
			{ name: "a-light.css", place: "psytogen" },
			{ name: "hostile.css", place: "project" },
			{ name: "mine.css", place: "user" },
		]);
		const nearest = await ask("/api/clean/theme/a-dark.css");
		expect([nearest.headers["content-type"], nearest.body]).toEqual([
			"text/css; charset=utf-8",
			":root {\n\t--ground: #222;\n}\n",
		]);
	});

	test("a theme served as its known properties alone, each a value of plain forms under any selector: no url(, image-set( or other function off the list, @import, \\, <, brace, control character, unclosed quote or parenthesis, quoted string inside a function, selector or unknown property", async () => {
		const served = await ask("/api/clean/theme/hostile.css");
		expect(served.body).toBe(
			':root {\n\t--ground: color-mix(in oklab, #0b0d10 40%, transparent);\n\t--font: "Inter Tight", -apple-system, sans-serif;\n\t--text: #fff;\n\t--glow: drop-shadow(0 1px 1.5px rgba(10, 60, 100, 0.22));\n}\n',
		);
	});

	test("each theme Psytogen ships is served with every property it sets", () => {
		const names = readdirSync(OBSERVATORY_THEMES);
		expect(names.length).toBeGreaterThan(0);
		for (const name of names) {
			const served = themeCss(
				readFileSync(join(OBSERVATORY_THEMES, name), "utf8"),
				THEME_PROPERTIES,
			);
			expect(
				[...served.matchAll(/^\t(--[\w-]+):/gm)].map(([, set]) => set),
				name,
			).toEqual([...THEME_PROPERTIES]);
		}
	});

	test("events: a change the re-map rule keeps tells each open stream once for a burst, after the re-map; one it does not keep, nothing; a watch that fails is told, and told again to a stream opened after", async () => {
		const open = await listen();
		try {
			expect(open.headers["content-type"]).toBe(
				"text/event-stream; charset=utf-8",
			);
			guarded(open.headers);
			const changed = "event: changed\ndata: {}\n\n";
			const settled = async () => {
				for (let i = 0; i < 100 && open.count(changed) === 0; i++) {
					await new Promise((later) => setTimeout(later, 50));
				}
				await new Promise((later) => setTimeout(later, 10 * COALESCE_MS));
			};
			fire("modules/orders/order.ts");
			fire("modules/orders/order.ts");
			await settled();
			fire("node_modules/x/index.ts");
			await settled();
			expect(open.count(changed)).toBe(1);
			fail(new Error("the watch stopped\nat its second line"));
			const unwatched =
				'event: unwatched\ndata: {"line":"the watch stopped"}\n\n';
			for (let i = 0; i < 100 && open.count(unwatched) === 0; i++) {
				await new Promise((later) => setTimeout(later, 10));
			}
			const after = await listen();
			try {
				expect([open.count(unwatched), after.count(unwatched)]).toEqual([1, 1]);
			} finally {
				after.close();
			}
		} finally {
			open.close();
		}
	});
});

describe("the observatory's built page, served", () => {
	const RUNNABLE: Record<string, string> = {
		".js": "text/javascript; charset=utf-8",
		".css": "text/css; charset=utf-8",
	};

	test("every file of the build answered at its address, each script and stylesheet as its type; index.html at a screen, referencing those files alone, holding no script without a src and no style element", async () => {
		const served = await serveView({
			key: "psytogen",
			page: OBSERVATORY_PAGE,
			reads: {},
			port: 0,
			token: TOKEN,
		});
		try {
			const files = readdirSync(OBSERVATORY_PAGE, {
				recursive: true,
				encoding: "utf8",
			})
				.map((path) => path.split(sep).join("/"))
				.filter((path) => statSync(join(OBSERVATORY_PAGE, path)).isFile())
				.filter((path) => path !== "index.html")
				.sort();
			expect(files.length).toBeGreaterThan(0);
			const index = await ask("/psytogen/map", {}, served.port);
			expect([index.status, index.headers["content-type"]]).toEqual([
				200,
				"text/html; charset=utf-8",
			]);
			const referenced = [
				...index.body.matchAll(/\s(?:src|href)="([^"]*)"/g),
			].map((m) => m[1]);
			expect(referenced.length).toBeGreaterThan(0);
			expect(
				referenced.filter((r) => !files.includes(`${r?.slice(1)}`)),
			).toEqual([]);
			expect(
				[...index.body.matchAll(/<script\b[^>]*>/g)].filter(
					(tag) => !/\ssrc="/.test(tag[0]),
				),
			).toEqual([]);
			expect(index.body).not.toMatch(/<style\b/);
			for (const file of files) {
				const got = await ask(`/${file}`, {}, served.port);
				const type = RUNNABLE[extname(file)];
				expect([file, got.status]).toEqual([file, 200]);
				if (type !== undefined)
					expect([file, got.headers["content-type"]]).toEqual([file, type]);
			}
		} finally {
			await served.close();
		}
	});
});

test("the served page and the written page each draw through the observatory's marks, whose span alone is classed direction", () => {
	for (const directory of [
		join(OBSERVATORY_PAGE, ASSETS),
		join(OBSERVATORY, WRITTEN_PAGE),
	]) {
		const scripts = readdirSync(directory)
			.filter((name) => name.endsWith(".js"))
			.map((name) => readFileSync(join(directory, name), "utf8"))
			.join("");
		expect(scripts, directory).toMatch(/className:[`"]direction[`"]/);
	}
});
