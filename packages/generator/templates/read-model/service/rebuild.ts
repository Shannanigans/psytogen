import { Caller, refuse, service } from "@psytogen/flow";
import { refuseAndTell } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { rebuildOf } from "../registration.ts";
import { mayRebuild, REBUILD_REFUSED } from "../rule.ts";

export const rebuild = service({
	name: "rebuild",
	description:
		"Rebuilds one of the module's stored read models from its facts, by its name.",
	input: Schema.Struct({ name: Schema.String }),
	run: ({ name }) =>
		Effect.gen(function* () {
			if (!mayRebuild(yield* Caller)) {
				return yield* refuse(REBUILD_REFUSED.reason, REBUILD_REFUSED.next);
			}
			const done = yield* rebuildOf(name);
			if (done === undefined) {
				return yield* refuse(
					`${name} is no stored read model of the module`,
					"give the name of one the module stores",
					"invalid",
				);
			}
			if ("stopped" in done) {
				return yield* refuseAndTell(
					`the rebuild of ${name} stopped: ${done.stopped}; next: ${done.next}`,
					`the rebuild of ${name} stopped before its end; the batches before it are kept`,
					"ask whoever runs this project to read why in the server's log, then run it again",
					"conflict",
				);
			}
			return done;
		}),
});
