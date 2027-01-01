import type { FastifyInstance, FastifyRequest } from "fastify";
import { contentSecurityPolicy } from "../../providers/csp/csp.ts";
import { inlineHashes } from "../clients/web/web.ts";

/** A browser opening an address names `text/html`; a script's call does not. An address the server has a route of its own for is never a page. */
export function asksForPage(
	request: Pick<FastifyRequest, "is404" | "headers">,
): boolean {
	return request.is404 && (request.headers.accept ?? "").includes("text/html");
}

/** Whatever refused it, a browser that asked for a page is answered one: the same status and headers, and none of the server's words. */
export function mountRefusals(app: FastifyInstance): void {
	app.decorate("refusal", { draw: undefined });
	app.addHook("onSend", async (request, reply, payload) => {
		const draw = app.refusal?.draw;
		if (draw === undefined || reply.statusCode < 400) return payload;
		if (!asksForPage(request)) return payload;
		if (`${reply.getHeader("content-type")}`.startsWith("text/html"))
			return payload;
		const wait = Number(reply.getHeader("retry-after") ?? Number.NaN);
		const page = await draw(
			reply.statusCode,
			Number.isFinite(wait) ? wait : undefined,
		);
		reply.removeHeader("content-length");
		reply.headers({
			"content-type": "text/html; charset=utf-8",
			"cache-control": "private, no-store",
			"content-security-policy": contentSecurityPolicy({
				hashes: inlineHashes(page),
			}),
		});
		return page;
	});
}
