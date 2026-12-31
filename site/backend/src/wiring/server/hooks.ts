import type { FastifyInstance } from "fastify";
import { ANSWERED_AFTER_MS } from "../../modules/Waitlist/address.ts";
import {
	joinStartSurface,
	leaveSurface,
} from "../../modules/Waitlist/surfaces.ts";
import { mountFloor } from "./floor.ts";

// The project's own hooks and plugins go here: after the security headers, before every route.
export function mountHooks(app: FastifyInstance): void {
	for (const { name } of [joinStartSurface, leaveSurface]) {
		mountFloor(app, name, ANSWERED_AFTER_MS);
	}
}
