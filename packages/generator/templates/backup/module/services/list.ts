import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { listCopies } from "../gateways/backup.ts";
import { BACKUP_REFUSED, mayBackUp } from "../rule.ts";
import { isOperator } from "../shell.ts";

export const list = service({
	name: "list",
	description:
		"Lists the copies of the database, the oldest first, a page at a time: `after` takes the `next` of the page before. `opens` says whether the keys set open it.",
	input: Schema.Struct({ after: Schema.optional(Schema.String) }),
	run: ({ after }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayBackUp(caller)) {
				return yield* refuse(BACKUP_REFUSED.reason, BACKUP_REFUSED.next);
			}
			return yield* listCopies(after);
		}),
});
