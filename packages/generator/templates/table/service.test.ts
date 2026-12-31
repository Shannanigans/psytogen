import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { TEST_ADDRESS } from "../../../../test/callers.ts";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { ADD_{{NAME}}_REFUSED } from "../rule.ts";
import { add{{Name}} } from "./add{{Name}}.ts";

const ran = (user: Calling["user"]) =>
	Effect.runPromise(
		Effect.result(
			runService(
				add{{Name}},
				{ id: "one", text: "first" },
				{ source: "trpc", address: TEST_ADDRESS, user },
				memoryStore(),
			),
		),
	);

test("add{{Name}} refuses nobody and a person who is not an admin", async () => {
	for (const user of [undefined, { id: "ada", role: null }]) {
		expect(await ran(user)).toMatchObject({
			_tag: "Failure",
			failure: ADD_{{NAME}}_REFUSED,
		});
	}
});

test("add{{Name}} adds the row for an admin", async () => {
	expect(await ran({ id: "ada", role: ADMIN })).toMatchObject({
		_tag: "Success",
		success: { id: "one" },
	});
});
