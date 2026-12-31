import { describeFailure, ipOf } from "@psytogen/flow";
import { tellLog } from "@psytogen/runtime";
import { APIError } from "better-auth/api";
import type { FastifyInstance } from "fastify";
import {
	headersOf,
	NO_URL,
	requestUrl,
	sendResponse,
} from "../../providers/offers/request.ts";
import { type Auth, CLIENT_IP } from "./auth.ts";
import { keepDayOf, unshared } from "./sessions.ts";
import { inTurn, whileSigningIn } from "./turns.ts";

export const NO_ADDRESS =
	"the request's connection closed before its address was read";

const withoutTokenKeys = (answer: unknown): string =>
	JSON.stringify(answer, (key, value) => (key === "token" ? undefined : value));

const WRONG_SIGN_IN = {
	code: "INVALID_EMAIL_OR_PASSWORD",
	message:
		"The email or the password is wrong, or the address is not confirmed yet",
};

/** The right password of an address not confirmed is answered as a wrong one, which would else tell that the address is known. */
const wrongSignIn = (path: string, answer: { code?: unknown } | null) =>
	path === "/api/auth/sign-in/email" &&
	(answer?.code === "EMAIL_NOT_VERIFIED" ||
		answer?.code === WRONG_SIGN_IN.code);

/** Two sign-ups of one address at once would tell an unproved one from a proved one; a change of password would write over a reset. */
function turnOf(path: string, body: unknown): string | undefined {
	if (
		path === "/api/auth/change-password" ||
		path === "/api/auth/reset-password"
	)
		return "password";
	const email = (body as { email?: unknown } | null | undefined)?.email;
	return path === "/api/auth/sign-up/email" && typeof email === "string"
		? `sign-up ${email.toLowerCase()}`
		: undefined;
}

const ASKS_RESET = "/api/auth/request-password-reset";

type Asked = { readonly email: string; readonly redirectTo?: string };

/** Answered as an address nobody holds, its own looked for after: the time an answer takes would else tell which are held. */
const askedOfNobody = (body: unknown): unknown => {
	const email = (body as Partial<Asked> | null | undefined)?.email;
	return typeof email === "string"
		? { ...(body as Asked), email: `${email}.invalid` }
		: body;
};

export function mountAuth(app: FastifyInstance, auth: Auth): void {
	app.route({
		method: ["GET", "POST"],
		url: "/api/auth/*",
		handler: async (request, reply) => {
			const url = requestUrl(request);
			if (url === undefined) return reply.code(400).send(NO_URL);
			const address = ipOf(request);
			if (typeof address !== "string") return reply.code(400).send(NO_ADDRESS);
			const headers = headersOf(request.headers);
			headers.set(CLIENT_IP, address);
			const asksReset =
				request.method === "POST" && url.pathname === ASKS_RESET;
			const body = asksReset ? askedOfNobody(request.body) : request.body;
			const answered = () =>
				auth.handler(
					new Request(url, {
						method: request.method,
						headers,
						...(body === undefined ? {} : { body: JSON.stringify(body) }),
					}),
				);
			const response = await (url.pathname.startsWith("/api/auth/sign-in/")
				? whileSigningIn(answered)
				: inTurn(turnOf(url.pathname, request.body), answered));
			if (asksReset && response.ok)
				inTurn("ask for a reset", () =>
					auth.api.requestPasswordReset({
						body: request.body as Asked,
						headers,
						request: new Request(url, { method: request.method, headers }),
					}),
				).catch((error) => {
					if (error instanceof APIError && error.statusCode < 500) return;
					tellLog(`a reset was not asked for: ${describeFailure(error)}`);
				});
			if (response.headers.has("set-cookie"))
				response.headers.set(
					"cache-control",
					unshared(response.headers.get("cache-control") ?? ""),
				);
			if (response.body === null) return sendResponse(reply, response, null);
			const text = await response.text();
			const json = /\bjson\b/i.test(response.headers.get("content-type") ?? "");
			if (!json || text === "") return sendResponse(reply, response, text);
			const answer = JSON.parse(text);
			if (wrongSignIn(url.pathname, answer))
				return reply.code(401).send(WRONG_SIGN_IN);
			if (
				request.method === "GET" &&
				url.pathname === "/api/auth/get-session" &&
				answer?.user
			)
				await keepDayOf(request, answer.user);
			return sendResponse(reply, response, withoutTokenKeys(answer));
		},
	});
}
