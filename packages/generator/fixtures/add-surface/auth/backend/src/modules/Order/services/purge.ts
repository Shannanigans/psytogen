import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { HOLDS_ADMIN_REFUSED, holdsAdmin } from "../rule.ts";

/** The placeholder the module's logic replaces. */
export const purge = service({
	name: "purge",
	description: "Answers ok.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			if (!holdsAdmin(yield* Caller)) {
				return yield* refuse(
					HOLDS_ADMIN_REFUSED.reason,
					HOLDS_ADMIN_REFUSED.next,
				);
			}
			return { ok: true };
		}),
});
