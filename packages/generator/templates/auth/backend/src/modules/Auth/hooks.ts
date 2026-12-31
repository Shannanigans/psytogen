import type { FastifyReply, FastifyRequest, RouteOptions } from "fastify";
import { NOT_SIGNED_IN } from "../../providers/procedures/trpc.ts";

export async function requireSession(
	request: FastifyRequest,
	reply: FastifyReply,
): Promise<void> {
	const session = await request.server.sessions.getSession(request);
	if (session === null) {
		await reply
			.code(401)
			.send({ error: "UNAUTHORIZED", message: NOT_SIGNED_IN });
	}
}

export function markSignIn(route: RouteOptions): void {
	const { onRequest, preParsing, preValidation, preHandler } = route;
	const hooks: unknown[] = [onRequest, preParsing, preValidation, preHandler];
	if (hooks.flat().includes(requireSession)) {
		Object.assign(route, { config: { ...route.config, signIn: true } });
	}
}
