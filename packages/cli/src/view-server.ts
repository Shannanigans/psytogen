import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
	STATUS_CODES,
} from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, sep } from "node:path";
import { ASSETS } from "@psytogen/observatory/model";
import { type Act, bodyMost, laneOf } from "./view-acts.js";

export const VIEW_HOST = "127.0.0.1";

export const VIEW_PORT = 4747;

export const OPENER_MS = 60_000;

const HEADERS: Readonly<Record<string, string>> = {
	"content-security-policy": [
		"default-src 'self'",
		"script-src 'self'",
		"style-src 'self'",
		"style-src-attr 'unsafe-inline'",
		"connect-src 'self'",
		"object-src 'none'",
		"frame-ancestors 'none'",
		"base-uri 'none'",
		"form-action 'none'",
	].join("; "),
	"x-content-type-options": "nosniff",
	"cross-origin-resource-policy": "same-origin",
	"referrer-policy": "no-referrer",
	"cache-control": "no-store",
};

const TYPES: Readonly<Record<string, string>> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".svg": "image/svg+xml",
	".woff2": "font/woff2",
};

const TEXT = "text/plain; charset=utf-8";

const READ_TYPES = {
	json: "application/json; charset=utf-8",
	css: "text/css; charset=utf-8",
} as const;

const SITES: readonly (string | undefined)[] = [
	undefined,
	"same-origin",
	"none",
];

const UNROUTABLE_KEYS = ["", ".", "..", ASSETS];

const ACT_TYPE = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;

export type ReadAnswer = {
	kind: keyof typeof READ_TYPES | "refused";
	text: string;
};

export type Read = (
	rest: readonly string[],
	query: URLSearchParams,
) => Promise<ReadAnswer | undefined>;

type Route =
	| { kind: "home" }
	| { kind: "screen" }
	| { kind: "asset"; path: readonly string[] }
	| { kind: "read"; name: string; rest: readonly string[] }
	| { kind: "missing" };

function routeOf(pathname: string, key: string): Route {
	let segments: string[];
	try {
		segments = pathname
			.split("/")
			.filter((s) => s !== "")
			.map(decodeURIComponent);
	} catch {
		return { kind: "missing" };
	}
	const [first, second, name, ...rest] = segments;
	if (first === undefined) return { kind: "home" };
	if (first === "api" && second === key && name !== undefined) {
		return { kind: "read", name, rest };
	}
	if (first === ASSETS && second !== undefined) {
		return { kind: "asset", path: segments };
	}
	if (first === key) return { kind: "screen" };
	return { kind: "missing" };
}

export type ViewServerOptions = {
	key: string;
	page: string;
	reads: Readonly<Record<string, Read>>;
	acts?: Readonly<Record<string, Act>>;
	by?: string | undefined;
	port?: number;
	token?: string;
	now?: () => number;
};

export type ViewServer = {
	url: string;
	port: number;
	token: string;
	/** Opens the page once: for a browser's arguments, which another user may read, never `url`. */
	opener(): string;
	changed(): void;
	journal(): void;
	evals(): void;
	acting(): void;
	unwatched(line: string): void;
	close(): Promise<void>;
};

type Answer = {
	status: number;
	type: string;
	body: string | Buffer;
	headers?: Readonly<Record<string, string>>;
};

const MISSING: Answer = { status: 404, type: TEXT, body: "no such address\n" };

function fileIn(
	directory: string,
	segments: readonly string[],
): Answer | undefined {
	const type = TYPES[extname(segments.at(-1) ?? "")];
	if (
		type === undefined ||
		segments.some((s) => s === "." || s === ".." || /[\\/\0]/.test(s))
	)
		return undefined;
	try {
		const base = realpathSync(directory);
		const file = realpathSync(join(base, ...segments));
		if (!file.startsWith(`${base}${sep}`) || !statSync(file).isFile())
			return undefined;
		return { status: 200, type, body: readFileSync(file) };
	} catch {
		return undefined;
	}
}

const cookiesNamed = (header: string | undefined, name: string): string[] =>
	(header ?? "").split(";").flatMap((pair) => {
		const at = pair.indexOf("=");
		return at > 0 && pair.slice(0, at).trim() === name
			? [pair.slice(at + 1).trim()]
			: [];
	});

const event = (name: string, data: object): string =>
	`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export async function serveView(
	options: ViewServerOptions,
): Promise<ViewServer> {
	if (UNROUTABLE_KEYS.includes(options.key)) {
		throw new Error(
			`the project key "${options.key}" cannot head an address; name the service otherwise in psytogen.ts`,
		);
	}
	const token = options.token ?? randomBytes(32).toString("base64url");
	const expected = Buffer.from(token, "utf8");
	const holds = (given: string): boolean => {
		const bytes = Buffer.from(given, "utf8");
		return bytes.length === expected.length && timingSafeEqual(bytes, expected);
	};
	const now = options.now ?? Date.now;
	const openers = new Map<string, number>();
	const takes = (given: string): boolean => {
		const until = openers.get(given);
		openers.delete(given);
		return until !== undefined && now() <= until;
	};
	const reads = new Map<string, Read>(Object.entries(options.reads));
	const acts = new Map<string, Act>(Object.entries(options.acts ?? {}));
	const offers = JSON.stringify({
		reads: ["offers", ...reads.keys(), "events"],
		acts: [...acts.keys()],
		by: options.by ?? null,
	});
	const caller = { by: options.by };
	const lanes = new Set<string>();
	reads.set("offers", async (rest) =>
		rest.length > 0 ? undefined : { kind: "json", text: offers },
	);
	const streams = new Set<ServerResponse>();
	let unwatched: string | undefined;
	let port = 0;
	let bound = "";

	const tell = (said: string) => {
		for (const s of streams) if (!s.writableEnded) s.write(said);
	};

	const gate = (req: IncomingMessage): Answer | URL => {
		const [host, ...more] = req.headersDistinct.host ?? [];
		if (host !== bound || more.length > 0) {
			return {
				status: 421,
				type: TEXT,
				body: `open http://${bound}/ as psytogen view printed it\n`,
			};
		}
		const posted = req.method === "POST";
		const site = req.headersDistinct["sec-fetch-site"] ?? [];
		if (
			posted
				? site.length !== 1 || site[0] !== "same-origin"
				: !SITES.includes(req.headers["sec-fetch-site"])
		) {
			return { status: 403, type: TEXT, body: "asked from another site\n" };
		}
		if (!posted && req.method !== "GET" && req.method !== "HEAD") {
			return {
				status: 405,
				type: TEXT,
				body: "the observatory answers GET and HEAD, and POST for an act\n",
				headers: { allow: "GET, HEAD, POST" },
			};
		}
		const url = URL.parse(req.url ?? "/", `http://${VIEW_HOST}`);
		if (url === null) {
			return { status: 400, type: TEXT, body: "not an address\n" };
		}
		const given = url.searchParams.get("token");
		if (posted) {
			const origin = req.headersDistinct.origin ?? [];
			if (origin.length !== 1 || origin[0] !== `http://${bound}`) {
				return { status: 403, type: TEXT, body: "acted from another origin\n" };
			}
			const type = req.headersDistinct["content-type"] ?? [];
			if (type.length !== 1 || !ACT_TYPE.test(type[0] ?? "")) {
				return {
					status: 415,
					type: TEXT,
					body: "an act's body is application/json\n",
				};
			}
			if (given !== null) {
				return { status: 403, type: TEXT, body: "an act carries no token\n" };
			}
		}
		const refused: Answer = {
			status: 403,
			type: TEXT,
			body: "open the address psytogen view printed\n",
		};
		if (given !== null) {
			if (!holds(given) && !takes(given)) return refused;
			return {
				status: 303,
				type: TEXT,
				body: "",
				headers: {
					location: "/",
					"set-cookie": `psytogen-view-${port}=${token}; HttpOnly; SameSite=Strict; Path=/`,
				},
			};
		}
		return cookiesNamed(req.headers.cookie, `psytogen-view-${port}`).some(holds)
			? url
			: refused;
	};

	const answer = (req: IncomingMessage, res: ServerResponse, a: Answer) => {
		const body =
			typeof a.body === "string" ? Buffer.from(a.body, "utf8") : a.body;
		res.writeHead(a.status, {
			...HEADERS,
			"content-type": a.type,
			"content-length": String(body.length),
			...a.headers,
		});
		res.end(req.method === "HEAD" ? undefined : body);
	};

	const stream = (req: IncomingMessage, res: ServerResponse): void => {
		res.writeHead(200, {
			...HEADERS,
			"content-type": "text/event-stream; charset=utf-8",
		});
		if (req.method === "HEAD") {
			res.end();
			return;
		}
		res.write(
			`: open\n\n${unwatched === undefined ? "" : event("unwatched", { line: unwatched })}`,
		);
		streams.add(res);
		res.on("close", () => streams.delete(res));
	};

	const respond = async (
		req: IncomingMessage,
		res: ServerResponse,
	): Promise<void> => {
		const passed = gate(req);
		if (!(passed instanceof URL)) return answer(req, res, passed);
		const route = routeOf(passed.pathname, options.key);
		const asAct = route.kind === "read" && route.name === "act";
		if (asAct !== (req.method === "POST")) {
			return answer(req, res, {
				status: 405,
				type: TEXT,
				body: asAct
					? "an act is asked by POST\n"
					: "only an act is asked by POST\n",
				headers: { allow: asAct ? "POST" : "GET, HEAD" },
			});
		}
		if (asAct) return act(req, res, route.rest, passed.search);
		switch (route.kind) {
			case "home":
				return answer(req, res, {
					status: 302,
					type: TEXT,
					body: "",
					headers: { location: `/${encodeURIComponent(options.key)}/map` },
				});
			case "screen":
				return answer(
					req,
					res,
					fileIn(options.page, ["index.html"]) ?? MISSING,
				);
			case "asset":
				return answer(req, res, fileIn(options.page, route.path) ?? MISSING);
			case "missing":
				return answer(req, res, MISSING);
		}
		if (route.name === "events" && route.rest.length === 0) {
			return stream(req, res);
		}
		const read = reads.get(route.name);
		const given =
			read === undefined
				? undefined
				: await read(route.rest, passed.searchParams);
		return answer(
			req,
			res,
			given === undefined
				? MISSING
				: given.kind === "refused"
					? { status: 400, type: TEXT, body: `${given.text}\n` }
					: { status: 200, type: READ_TYPES[given.kind], body: given.text },
		);
	};

	const bodyOf = (
		req: IncomingMessage,
		most: number,
	): Promise<string | undefined> =>
		new Promise((done, fail) => {
			const length = Number(req.headers["content-length"] ?? 0);
			if (!Number.isSafeInteger(length) || length > most) {
				req.resume();
				return done(undefined);
			}
			const chunks: Buffer[] = [];
			let size = 0;
			req.on("data", (chunk: Buffer) => {
				size += chunk.length;
				if (size <= most) chunks.push(chunk);
			});
			req.on("end", () =>
				done(size > most ? undefined : Buffer.concat(chunks).toString("utf8")),
			);
			req.on("error", fail);
		});

	const act = async (
		req: IncomingMessage,
		res: ServerResponse,
		rest: readonly string[],
		search: string,
	): Promise<void> => {
		const [name, ...more] = rest;
		const run = name === undefined ? undefined : acts.get(name);
		const said = (status: number, line: string) =>
			answer(req, res, {
				status,
				type: READ_TYPES.json,
				body: JSON.stringify({ line }),
			});
		if (run === undefined || more.length > 0 || search !== "") {
			req.resume();
			return answer(req, res, MISSING);
		}
		const most = bodyMost(name ?? "");
		const body = await bodyOf(req, most);
		if (body === undefined) {
			return said(413, `an act's body is at most ${most} bytes`);
		}
		const lane = laneOf(name ?? "");
		if (lane !== undefined && lanes.has(lane))
			return said(409, "another act is running; ask again once it answers");
		if (lane !== undefined) lanes.add(lane);
		const free = () => {
			if (lane !== undefined) lanes.delete(lane);
		};
		try {
			const { status, line, over } = await run(body, caller);
			if (over === undefined) free();
			else over.then(free, free);
			return said(status, line);
		} catch (error) {
			free();
			throw error;
		}
	};

	const server = createServer((req, res) => {
		respond(req, res).catch((error: unknown) => {
			const line = (
				error instanceof Error ? error.message : String(error)
			).split("\n")[0];
			if (!res.headersSent) {
				answer(req, res, { status: 500, type: TEXT, body: `${line}\n` });
			} else res.destroy();
		});
	});
	server.on("clientError", (error: NodeJS.ErrnoException, socket) => {
		if (!socket.writable) return socket.destroy();
		const status =
			error.code === "HPE_HEADER_OVERFLOW"
				? 431
				: error.code === "ERR_HTTP_REQUEST_TIMEOUT"
					? 408
					: 400;
		const lines = Object.entries(HEADERS)
			.map(([name, value]) => `${name}: ${value}\r\n`)
			.join("");
		socket.end(
			`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\n${lines}content-length: 0\r\nconnection: close\r\n\r\n`,
		);
	});
	await new Promise<void>((done, fail) => {
		server.once("error", fail);
		server.listen(options.port ?? VIEW_PORT, VIEW_HOST, () => {
			server.off("error", fail);
			done();
		});
	});
	const address = server.address() as AddressInfo;
	port = address.port;
	bound = `${address.address}:${port}`;
	return {
		url: `http://${bound}/?token=${token}`,
		port,
		token,
		opener: () => {
			for (const [old, until] of openers)
				if (now() > until) openers.delete(old);
			const one = randomBytes(32).toString("base64url");
			openers.set(one, now() + OPENER_MS);
			return `http://${bound}/?token=${one}`;
		},
		changed: () => tell(event("changed", {})),
		journal: () => tell(event("journal", {})),
		evals: () => tell(event("evals", {})),
		acting: () => tell(event("acting", {})),
		unwatched: (line) => {
			unwatched = line;
			tell(event("unwatched", { line }));
		},
		close: () =>
			new Promise<void>((done) => {
				for (const s of streams) s.end();
				streams.clear();
				server.close(() => done());
				server.closeAllConnections();
			}),
	};
}
