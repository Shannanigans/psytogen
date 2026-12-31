import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { HOLDS_ADMIN_REFUSED, holdsAdmin } from "../rule.ts";

/** The placeholder the module's logic replaces. */
export const remove = service({
	name: "remove",
	description: "Answers the id it is given.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			if (!holdsAdmin(yield* Caller)) {
				return yield* refuse(
					HOLDS_ADMIN_REFUSED.reason,
					HOLDS_ADMIN_REFUSED.next,
				);
			}
			return { id };
		}),
});
