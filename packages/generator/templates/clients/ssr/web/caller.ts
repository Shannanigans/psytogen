import { STATUS_CODES } from "node:http";
import { ipOf } from "@psytogen/flow";
import type { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";
import type { FastifyRequest } from "fastify";
import {
	RefusalError,
	type Session,
	waitOf,
} from "../../../providers/procedures/trpc.ts";
import { appRouter } from "../../trpc/appRouter.ts";

export type PageContext = {
	caller: ReturnType<typeof appRouter.createCaller>;
	session: Session;
};

export function throwRefusal({ error }: { readonly error: TRPCError }): void {
	const status = getHTTPStatusCodeFromError(error);
	if (!(error instanceof RefusalError) && status >= 500) return;
	throw Response.json(
		{ message: error.message },
		{
			status,
			statusText: STATUS_CODES[status] ?? "",
			headers: waitOf([error]),
		},
	);
}

export async function contextFor(
	request: FastifyRequest,
): Promise<PageContext> {
	const ip = ipOf(request);
	const session = await request.server.sessions.getSession(request);
	return {
		caller: appRouter.createCaller(
			{ session, ip, source: "page" },
			{ onError: throwRefusal },
		),
		session,
	};
}
