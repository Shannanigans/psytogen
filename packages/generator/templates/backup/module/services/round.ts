import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { keepSchedule } from "../gateways/backup.ts";
import { BACKUP_REFUSED, mayBackUp } from "../rule.ts";
import { isOperator } from "../shell.ts";

export const round = service({
	name: "round",
	description:
		"Takes the copy that is due, if one is, removes those past their time, and answers the milliseconds until the next. A failure is told in the log and tried again within the hour, never the schedule's end.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayBackUp(caller)) {
				return yield* refuse(BACKUP_REFUSED.reason, BACKUP_REFUSED.next);
			}
			return { rest: yield* keepSchedule() };
		}),
});
