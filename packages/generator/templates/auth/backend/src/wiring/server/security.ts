import cors from "@fastify/cors";
import { refuseOtherSites } from "@psytogen/runtime";
import type { FastifyInstance } from "fastify";
import { trustedOrigins } from "../../modules/Auth/auth.ts";
import { contentSecurityPolicy } from "../../providers/csp/csp.ts";

export function corsAllows(origin: string | undefined): boolean {
	return origin !== undefined && trustedOrigins().includes(origin);
}

export const HEADERS: Readonly<Record<string, string>> = {
	"content-security-policy": contentSecurityPolicy(),
	"x-content-type-options": "nosniff",
	"referrer-policy": "same-origin",
	"x-frame-options": "DENY",
};

export function mountSecurity(app: FastifyInstance): void {
	app.register(cors, {
		origin: (origin, allow) => allow(null, corsAllows(origin)),
		credentials: true,
		methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
		allowedHeaders: ["content-type", "authorization"],
	});
	app.addHook("onRequest", refuseOtherSites(corsAllows));
	app.addHook("onSend", async (_request, reply, payload) => {
		for (const [name, value] of Object.entries(HEADERS)) {
			if (!reply.hasHeader(name)) reply.header(name, value);
		}
		return payload;
	});
}
