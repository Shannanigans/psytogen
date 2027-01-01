import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { entryOf } from "../gateways/links.ts";
import { remove } from "./remove.ts";

/** An address taken off already is answered as one taken off now. */
export const leave = service({
	name: "leave",
	description:
		"Deletes the address of the entry a mailed link that takes it off was made for.",
	input: Schema.Struct({ token: Schema.String }),
	run: ({ token }) =>
		Effect.gen(function* () {
			const id = yield* entryOf("leave", token);
			if (id === undefined) {
				return yield* refuse(
					"this link does not take an address off",
					"open it again from the mail, whole",
					"invalid",
				);
			}
			yield* remove.run({ id, why: "left" });
			return { left: true };
		}),
});
