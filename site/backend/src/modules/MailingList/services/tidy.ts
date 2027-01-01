import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import {
	MAILED_AGAIN_AFTER_MS,
	SILENT_AT_MOST_MS,
	UNCONFIRMED_AT_MOST_MS,
} from "../periods.ts";
import { deleteConfirmations } from "../tables/confirmation.ts";
import { deleteOverdue, now } from "../tables/subscriber.ts";

export const tidy = service({
	name: "tidy",
	description:
		"Deletes the whole list once nothing was sent to it for twelve months, an address left unconfirmed, and the marks that space the mails once a day is past.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const at = yield* now();
			yield* deleteOverdue({
				silent: at - SILENT_AT_MOST_MS,
				unconfirmed: at - UNCONFIRMED_AT_MOST_MS,
			});
			yield* deleteConfirmations(at - MAILED_AGAIN_AFTER_MS);
			return { looked: true };
		}),
});
