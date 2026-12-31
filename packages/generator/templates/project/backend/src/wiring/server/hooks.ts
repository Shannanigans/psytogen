import type { FastifyInstance } from "fastify";

// The project's own hooks and plugins go here: after the security headers, before every route.
export function mountHooks(_app: FastifyInstance): void {}
