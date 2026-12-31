import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { takeCopy } from "../gateways/backup.ts";
import { BACKUP_REFUSED, mayBackUp } from "../rule.ts";
import { daysAfter, KEPT_DAYS } from "../schedule.ts";
import { isOperator } from "../shell.ts";

export const take = service({
	name: "take",
	description:
		"Takes a copy of the database now, beside the schedule's, and answers its id and when it is past its time.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayBackUp(caller)) {
				return yield* refuse(BACKUP_REFUSED.reason, BACKUP_REFUSED.next);
			}
			return yield* takeCopy(daysAfter(KEPT_DAYS, new Date()));
		}),
});
