import { randomUUID } from "node:crypto";
import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { hashOf, newKey } from "../keys.ts";
import { addKey } from "../repository.ts";
import { ISSUE_KEY_REFUSED, mayIssueKey } from "../rule.ts";

export const issueKey = service({
	name: "issueKey",
	description:
		"Issues a key for a user: the secret is answered once and never stored.",
	input: Schema.Struct({
		user: Schema.String,
		name: Schema.String,
		expiresAt: Schema.optional(Schema.NullOr(Schema.DateFromString)),
	}),
	run: ({ user, name, expiresAt }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayIssueKey(caller, { owner: user })) {
				return yield* refuse(ISSUE_KEY_REFUSED.reason, ISSUE_KEY_REFUSED.next);
			}
			const expiry =
				expiresAt === undefined || expiresAt === null ? null : expiresAt;
			if (expiry !== null && expiry.getTime() <= Date.now()) {
				return yield* refuse(
					"a key's expiry must be in the future",
					"give a date still ahead, or none",
					"invalid",
				);
			}
			const key = newKey();
			const id = randomUUID();
			yield* addKey({
				id,
				userId: user,
				name,
				hash: hashOf(key),
				expiresAt: expiry,
			});
			return { id, name, expiresAt: expiry, key };
		}),
});
