import { Readable } from "node:stream";
import Fastify, { type FastifyInstance } from "fastify";
import { expect, test } from "vitest";
import { libraryAnswer, librarySession } from "../../../test/users.ts";
import type { Auth } from "../Auth/auth.ts";
import { sessionsOf } from "../Auth/sessions.ts";
import { MAX_FILE_BYTES, NONE } from "../Journal/limits.ts";
import { takeFiles, UPLOAD_ROUTE } from "./bytes.ts";
import { registerRoutes } from "./routes.ts";

const most = MAX_FILE_BYTES as number | typeof NONE;

const served = (signedIn: boolean) => {
	const app = Fastify();
	const session = signedIn ? librarySession("1", null) : null;
	const auth = { api: { getSession: async () => libraryAnswer(session) } };
	app.decorate("sessions", sessionsOf(auth as unknown as Pick<Auth, "api">));
	takeFiles(app);
	return app;
};

const capOf = (app: FastifyInstance) =>
	most === NONE ? (app.initialConfig.bodyLimit as number) : most;

const sent = async (
	app: FastifyInstance,
	url: string,
	payload: Buffer | Readable,
) =>
	(
		await app.inject({
			method: "POST",
			url,
			headers: { "content-type": "application/octet-stream" },
			payload,
		})
	).statusCode;

test("a body of bytes is the upload route's input bytes; one past MAX_FILE_BYTES, or with NONE past the server's own limit, is answered 413 whether its length is stated or streamed, and never handed to the route; any other route refuses bytes 415", async () => {
	const app = served(false);
	const cap = capOf(app);
	const handed: string[] = [];
	app.route({
		method: UPLOAD_ROUTE.method,
		url: UPLOAD_ROUTE.url,
		handler: async (request) => {
			handed.push(`${(request.body as Uint8Array).byteLength}`);
			return {};
		},
	});
	app.post("/other", async () => {
		handed.push("other");
		return {};
	});
	const under = Math.min(1024, cap);
	expect(await sent(app, UPLOAD_ROUTE.url, Buffer.alloc(under))).toBe(200);
	expect(await sent(app, UPLOAD_ROUTE.url, Buffer.alloc(cap + 1))).toBe(413);
	const streamed = Readable.from([Buffer.alloc(cap), Buffer.alloc(1)]);
	expect(await sent(app, UPLOAD_ROUTE.url, streamed)).toBe(413);
	expect(await sent(app, "/other", Buffer.alloc(under))).toBe(415);
	expect(handed).toEqual([`${under}`]);
	await app.close();
});

test("the route routes.ts registers is the one bytes are taken by: a caller with no session is refused 401 before its body is read; with a session, a body past the cap is refused 413", async () => {
	for (const [signedIn, status] of [
		[false, 401],
		[true, 413],
	] as const) {
		const app = served(signedIn);
		registerRoutes(app);
		const over = Buffer.alloc(capOf(app) + 1);
		expect(await sent(app, UPLOAD_ROUTE.url, over)).toBe(status);
		await app.close();
	}
});
