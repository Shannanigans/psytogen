import type { FastifyInstance } from "fastify";
import { joinStartSurface } from "../../modules/MailingList/surfaces.ts";
import { ANSWERED_AFTER_MS } from "../../paths/web.ts";
import { mountFloor } from "./floor.ts";
import { mountRefusals } from "./refusal.ts";

// The project's own hooks and plugins go here: after the security headers, before every route.
export function mountHooks(app: FastifyInstance): void {
	mountFloor(app, joinStartSurface.name, ANSWERED_AFTER_MS);
	mountRefusals(app);
}
