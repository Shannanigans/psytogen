import {
	joinRequest,
	lastTelemetry,
	measureRequest,
	nameRoute,
	nameTypedCalls,
	telemetryOn,
} from "@psytogen/runtime";
import type { FastifyInstance } from "fastify";
import { appRouter } from "../trpc/appRouter.ts";

export function mountTelemetry(app: FastifyInstance): void {
	if (!telemetryOn()) return;
	nameTypedCalls(appRouter);
	app.addHook("onRoute", nameRoute);
	app.addHook("preHandler", joinRequest());
	app.addHook("onResponse", measureRequest);
	app.addHook("onClose", lastTelemetry);
}
