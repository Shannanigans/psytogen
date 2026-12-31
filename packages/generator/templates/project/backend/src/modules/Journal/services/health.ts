import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { healthNow } from "../registry.ts";

/** Offered to anyone, a host's health check among them, so it asks no caller. */
export const health = service({
	name: "health",
	description:
		"Whether the server serves, and whether something is wrong, never what: the server's log says that.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const now = yield* healthNow();
			if (now.state === "starting") {
				return yield* refuse(
					"the server is starting and serves nobody yet",
					"ask again in a few seconds",
					"unavailable",
				);
			}
			return now;
		}),
});
