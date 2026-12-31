import { Caller, refuse, service } from "@psytogen/flow";
import { Duration, Effect, Schema } from "effect";
import { copyAt, restoreCopy } from "../gateways/backup.ts";
import { place } from "../gateways/place.ts";
import { settle } from "../gateways/settle.ts";
import { ON_RESTORED } from "../restored.ts";
import { BACKUP_REFUSED, mayBackUp } from "../rule.ts";
import { isPastKept, KEPT_DAYS } from "../schedule.ts";
import { isOperator } from "../shell.ts";

const earlier = (at: Date, by: Duration.Input): string =>
	new Date(at.getTime() - Duration.toMillis(by)).toISOString();

export const restore = service({
	name: "restore",
	description:
		"Puts the database back as the copy `id` has it: made whole beside the one in use, then put in its place, whose new name it answers as `before`. What was written since the copy is in that one alone. `drop` holds the statement that drops each database restores have left, everybody's data in each. With GDPR support, a copy taken longer ago than any is kept is refused unless `pastKept` is true: who was erased since may be known no longer.",
	input: Schema.Struct({
		id: Schema.String,
		pastKept: Schema.optional(Schema.Boolean),
	}),
	run: ({ id, pastKept }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isOperator(caller) && !mayBackUp(caller)) {
				return yield* refuse(BACKUP_REFUSED.reason, BACKUP_REFUSED.next);
			}
			const why = Object.values(ON_RESTORED);
			if (why.length > 0 && pastKept !== true) {
				const copy = yield* copyAt(id);
				if (copy !== undefined && isPastKept(copy, new Date())) {
					return yield* refuse(
						`the copy was taken at ${copy.takenAt}, and none is kept longer than ${KEPT_DAYS} days, nor who was erased or called their request off since: a restore may bring them back and say nothing`,
						`restore a later copy, or this one all the same by pnpm command backup.restore '${JSON.stringify({ id, pastKept: true })}'`,
						"conflict",
					);
				}
			}
			const restored = yield* restoreCopy(id);
			const since = earlier(new Date(restored.takenAt), "1 day");
			const now = new Date();
			const asked = { since, before: now.toISOString() };
			if ("beside" in restored) {
				yield* settle({ beside: restored.beside, fresh: true }, asked);
			}
			const { before, left } = yield* place(restored);
			const drop = left.map(
				(name) => `DROP DATABASE "${name.replaceAll('"', '""')}"`,
			);
			yield* settle(
				{ fresh: !("beside" in restored), drop },
				"beside" in restored
					? { ...asked, since: earlier(now, "5 minutes") }
					: asked,
			);
			return {
				restored: id,
				before,
				drop,
				...(why.length === 0 ? {} : { why }),
			};
		}),
});
