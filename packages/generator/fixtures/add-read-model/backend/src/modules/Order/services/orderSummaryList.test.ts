import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { LIST_ALL_REFUSED } from "../rule.ts";
import { orderSummaryList as listed } from "./orderSummaryList.ts";

const ran = (user: Calling["user"]) =>
	Effect.runPromise(
		Effect.result(
			runService(listed, {}, { source: "command", user }, memoryStore()),
		),
	);

test("the list refuses nobody and a person who is not an admin, and reads the table for an admin, which a store with no database refuses", async () => {
	for (const user of [undefined, { id: "ada", role: null }]) {
		expect(await ran(user)).toMatchObject({
			_tag: "Failure",
			failure: LIST_ALL_REFUSED,
		});
	}
	await expect(ran({ id: "ada", role: ADMIN })).rejects.toThrow(
		"this store has no database",
	);
});
