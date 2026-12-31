import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { ROLES } from "../../../providers/procedures/roles.ts";
import { credential } from "../gateways/credential.ts";
import { addUser, setRoleOf, unprovedOf } from "../repository.ts";

export const provision = service({
	name: "provision",
	description:
		"Makes a user who signs in with a password, holding a role or none, in place of a sign-up with the email not confirmed yet; given no password, changes the role of a user who exists, null taking it away, in two calls: with no id it changes nothing and answers the account holding the email, and with that account's id it changes the role. It asks no rule: whatever runs it may.",
	input: Schema.Struct({
		email: Schema.String,
		id: Schema.optional(Schema.String),
		role: Schema.NullOr(Schema.String),
		password: Schema.optional(Schema.RedactedFromValue(Schema.String)),
	}),
	run: ({ email, id, role, password }) =>
		Effect.gen(function* () {
			if (role !== null && !ROLES.includes(role)) {
				return yield* refuse(
					`the role given is not one of this project's (${ROLES.join(", ")})`,
					"give one of them, or null to take the role away",
					"invalid",
				);
			}
			const held = email.toLowerCase();
			if (password === undefined) {
				return yield* setRoleOf({ email: held, id, role }, null);
			}
			const made = yield* credential(password);
			yield* addUser({
				id: made.user,
				account: made.account,
				email: held,
				name: held.slice(0, held.indexOf("@")),
				role,
				hash: made.hash,
				instead: (yield* unprovedOf(held, { waiting: true })) ?? null,
			});
			return { given: true as const, id: made.user, email: held, role };
		}),
});
