import { STATUS_CODES } from "node:http";
import {
	type CountedSessions,
	countArrival,
	countBatch,
	countedSessions,
	refuseWhilePaused,
	TooManyRequests,
} from "@psytogen/runtime";
import type { TRPCError } from "@trpc/server";
import {
	type FastifyTRPCPluginOptions,
	fastifyTRPCPlugin,
} from "@trpc/server/adapters/fastify";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import type { Auth } from "../../modules/Auth/auth.ts";
import { mountAuth } from "../../modules/Auth/handler.ts";
import { markSignIn } from "../../modules/Auth/hooks.ts";
import { sendRenewed, sessionsOf } from "../../modules/Auth/sessions.ts";
import { health } from "../../modules/Journal/services/health.ts";
import { registerRoutes as registerOrderRoutes } from "../../modules/Order/routes.ts";
import { environment, trustProxy } from "../../providers/env/env.ts";
import { handle, tooMany } from "../../providers/offers/offers.ts";
import {
	createContext,
	errorLine,
	RefusalError,
	type Session,
	waitOf,
} from "../../providers/procedures/trpc.ts";
import { mountMcp } from "../mcp/mcp.ts";
import { type AppRouter, appRouter } from "../trpc/appRouter.ts";
import { mountHooks } from "./hooks.ts";
import { mountSecurity } from "./security.ts";
import { mountTelemetry } from "./telemetry.ts";
// psytogen:route-imports

/** Fastify's own 100 refuses a batch of names. Raise it together with the client's `MAX_URL_LENGTH`. */
export const MAX_PARAM_LENGTH = 5000;

export const REQUEST_TIMEOUT = 120_000;

export const ADDRESS_REQUESTS = 600;

export const ACCOUNT_REQUESTS = 600;

export const REQUEST_WINDOW = "1 minute";

export const MOST_FOLLOWS = 50;

/** A follow is opened again after this, its session read afresh: the longest a signed-out session's follow goes on. The client's `TRIES` add up to more. */
export const FOLLOW_TIME = "5 minutes";

export function originForm(request: {
	readonly url?: string | undefined;
}): string {
	const target = request.url ?? "";
	if (target.startsWith("/")) return target;
	const url = URL.parse(target);
	return url?.protocol === "http:" || url?.protocol === "https:"
		? `${url.pathname}${url.search}`
		: target;
}

function countedOnArrival(sessions: CountedSessions<FastifyRequest, Session>) {
	const passing = new WeakSet<FastifyInstance>();
	return {
		arriving: {
			...sessions,
			count: async (request: FastifyRequest, calls: number) => {
				if (!passing.has(request.server)) await sessions.count(request, calls);
			},
		},
		countPassedOn: (scope: FastifyInstance) => {
			if (environment() !== "development") return;
			passing.add(scope);
			scope.addHook("onRequest", countArrival(sessions));
		},
	};
}

export function buildApp(auth: Auth) {
	const app = Fastify({
		forceCloseConnections: true,
		requestTimeout: REQUEST_TIMEOUT,
		rewriteUrl: originForm,
		routerOptions: { maxParamLength: MAX_PARAM_LENGTH },
		trustProxy: trustProxy(),
	});
	const sessions = countedSessions(sessionsOf(auth), {
		address: ADDRESS_REQUESTS,
		account: ACCOUNT_REQUESTS,
		window: REQUEST_WINDOW,
		follows: MOST_FOLLOWS,
		followTime: FOLLOW_TIME,
	});
	app.decorate("sessions", sessions);
	const { arriving, countPassedOn } = countedOnArrival(sessions);
	app.decorate("countPassedOn", countPassedOn);
	mountTelemetry(app);
	app.addHook("onRequest", countArrival(arriving));
	app.addHook("preHandler", refuseWhilePaused());
	app.addHook("preHandler", countBatch(sessions));
	app.addHook("onSend", sendRenewed);
	mountSecurity(app);
	mountHooks(app);
	app.addHook("onRoute", markSignIn);
	app.addHook("onError", async (request, reply, error) => {
		const line = httpErrorLine(
			request.method,
			request.url,
			error,
			reply.statusCode,
		);
		if (line !== undefined) process.stderr.write(line);
	});
	app.setErrorHandler((error, _request, reply) => {
		if (error instanceof TooManyRequests) return tooMany(reply, error);
		const answer = hidden(error, reply.statusCode);
		if (answer !== undefined) reply.code(answer.statusCode).send(answer);
		else if (error instanceof Error) reply.send(error);
		else reply.code(statusOf(error, reply.statusCode)).send(error);
	});
	app.route({
		method: "GET",
		url: "/health",
		handler: handle(health),
	});
	mountAuth(app, auth);
	registerOrderRoutes(app);
	mountMcp(app);
	// psytogen:routes
	app.register(fastifyTRPCPlugin, {
		prefix: "/trpc",
		trpcOptions: {
			router: appRouter,
			createContext,
			responseMeta: ({ errors }) => ({ headers: waitOf(errors) }),
			onError({ error, type, path, ctx }) {
				const line = trpcErrorLine(error, type, path, ctx?.session?.user.id);
				if (line !== undefined) process.stderr.write(line);
			},
		} satisfies FastifyTRPCPluginOptions<AppRouter>["trpcOptions"],
	});
	return app;
}

export function trpcErrorLine(
	error: TRPCError,
	type: string,
	path: string | undefined,
	user: string | undefined,
): string | undefined {
	if (error instanceof RefusalError || getHTTPStatusCodeFromError(error) < 500)
		return undefined;
	return `trpc: ${type} ${path ?? "an unknown path"} failed ${error.code}: ${errorLine(error.cause ?? error)}; ${user === undefined ? "no user" : `user ${user}`}\n`;
}

export function statusOf(error: unknown, set: number): number {
	const stated = (error ?? {}) as { status?: unknown; statusCode?: unknown };
	if (typeof stated.statusCode === "number" && stated.statusCode >= 400)
		return stated.statusCode;
	if (typeof stated.status === "number" && stated.status >= 400)
		return stated.status;
	return set >= 400 ? set : 500;
}

export function hidden(
	error: unknown,
	set: number,
): { statusCode: number; error: string; message: string } | undefined {
	const statusCode = statusOf(error, set);
	if (environment() === "development" || statusCode < 500) return undefined;
	return { statusCode, error: STATUS_CODES[statusCode] ?? "", message: "" };
}

export function httpErrorLine(
	method: string,
	url: string,
	error: unknown,
	set: number,
): string | undefined {
	const status = statusOf(error, set);
	if (status < 500) return undefined;
	return `http: ${method} ${url.split("?")[0] ?? ""} failed ${status}: ${errorLine(error)}\n`;
}
