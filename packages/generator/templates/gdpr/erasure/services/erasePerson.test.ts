import { memoryStore, runService } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import { ERASE_PERSON_REFUSED } from "../rule.ts";
import { erasePerson } from "./erasePerson.ts";

test("erasePerson refuses everybody but an admin, the person themself and an agent acting for them among them", async () => {
	for (const source of ["trpc", "agent", "command"] as const) {
		for (const role of [null, ...ROLES.filter((each) => each !== ADMIN)]) {
			for (const user of [undefined, { id: "bob", role }]) {
				expect(
					await Effect.runPromise(
						Effect.result(
							runService(
								erasePerson,
								{ person: "bob" },
								callerOn(source, user),
								memoryStore(),
							),
						),
					),
					`${source} ${JSON.stringify(user)}`,
				).toMatchObject({ _tag: "Failure", failure: ERASE_PERSON_REFUSED });
			}
		}
	}
});

test("what names no account's id, a party's id among it, does not decode", () => {
	for (const person of ["", "user:ada", "agent:support", "a/b", "%"]) {
		expect(
			Schema.decodeUnknownResult(erasePerson.input)({ person })._tag,
			person,
		).toBe("Failure");
	}
});
