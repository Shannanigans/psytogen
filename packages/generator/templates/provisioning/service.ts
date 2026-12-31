import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { ROLES } from "../../../providers/procedures/roles.ts";
import { setRoleOf } from "../repository.ts";
import { maySetRole, SET_ROLE_REFUSED } from "../rule.ts";

export const setRole = service({
	name: "setRole",
	description:
		"Gives the user an email names one of the project's roles, or takes their role away when role is null, in two calls: with no id it changes nothing and answers the account holding the email, when it joined, whether it is signed in now and its present role; with that account's id it changes the role. Show the person asking the account before the second call.",
	input: Schema.Struct({
		email: Schema.String,
		id: Schema.optional(Schema.String),
		role: Schema.NullOr(Schema.String),
	}),
	run: ({ email, id, role }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const user = caller.user;
			if (user === undefined || !maySetRole(caller)) {
				return yield* refuse(SET_ROLE_REFUSED.reason, SET_ROLE_REFUSED.next);
			}
			if (role !== null && !ROLES.includes(role)) {
				return yield* refuse(
					`the role given is not one of this project's (${ROLES.join(", ")})`,
					"give one of them, or null to take the role away",
					"invalid",
				);
			}
			return yield* setRoleOf(
				{ email: email.toLowerCase(), id, role },
				user.id,
			);
		}),
});
