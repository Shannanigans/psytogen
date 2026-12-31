import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { LIST_USERS_REFUSED, mayListUsers } from "../rule.ts";
import { usersPage } from "../users.ts";

export const users = service({
	name: "users",
	description:
		"Lists the users, newest joined first, a page at a time (before: the next a full page answers): each one's id, role and when they joined, never a name, email, key or session.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			if (!mayListUsers(yield* Caller)) {
				return yield* refuse(
					LIST_USERS_REFUSED.reason,
					LIST_USERS_REFUSED.next,
				);
			}
			const listed = yield* usersPage(pageOf(page));
			if (listed === undefined) {
				return yield* refuse(
					"before names no user, so the page after it is not known",
					"read the newest page again",
					"not found",
				);
			}
			return listed;
		}),
});
