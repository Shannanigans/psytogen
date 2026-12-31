import type { FastifyReply, FastifyRequest } from "fastify";

export async function requireSession(
	request: FastifyRequest,
	reply: FastifyReply,
): Promise<void> {
	const session = await request.server.auth.api.getSession({});
	if (session === null) {
		await reply.code(401).send({ error: "UNAUTHORIZED" });
	}
}
