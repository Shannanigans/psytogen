import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { HOLDS_ADMIN_REFUSED } from "../rule.ts";
import { purge } from "./purge.ts";

test("purge answers a person holding the role admin and refuses any other", async () => {
	const users: ReadonlyArray<[Calling["user"], boolean]> = [
		[undefined, false],
		[{ id: "ada", role: null }, false],
		[{ id: "ada", role: ADMIN }, true],
	];
	for (const [user, admitted] of users) {
		const caller: Calling = { source: "command", user };
		const ran = await Effect.runPromise(
			Effect.result(runService(purge, {}, caller, memoryStore())),
		);
		expect(ran, JSON.stringify(user)).toMatchObject(
			admitted
				? { _tag: "Success" }
				: { _tag: "Failure", failure: HOLDS_ADMIN_REFUSED },
		);
	}
});
