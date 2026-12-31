import { gateway, refuse } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import { credentials } from "../library.ts";

export const credential = gateway(
	(password: Redacted.Redacted<string>) =>
		Effect.gen(function* () {
			const library = yield* Effect.promise(credentials);
			const { min, max } = library.lengths;
			const typed = Redacted.value(password);
			if (typed.length < min || typed.length > max) {
				return yield* refuse(
					`the password must be ${min} to ${max} characters`,
					`give one of ${min} to ${max} characters`,
					"invalid",
				);
			}
			const user = library.id("user");
			const account = library.id("account");
			if (user === false || account === false) {
				return yield* Effect.die(
					new Error(
						'the sign-in library leaves each id to its database (advanced.database.generateId), and addUser does not read one back; next: give generateId "uuid" or a function returning an id in auth.ts, or leave it unset',
					),
				);
			}
			const hash = yield* Effect.promise(() => library.hash(typed));
			return { user, account, hash };
		}),
	{ sends: false, reaches: "the sign-in library" },
);
