import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { TEST_ADDRESS } from "../../../../test/callers.ts";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { ADD_LEDGER_ENTRY_ARCHIVE_REFUSED } from "../rule.ts";
import { addLedgerEntryArchive } from "./addLedgerEntryArchive.ts";

const ran = (user: Calling["user"]) =>
	Effect.runPromise(
		Effect.result(
			runService(
				addLedgerEntryArchive,
				{ id: "one", text: "first" },
				{ source: "trpc", address: TEST_ADDRESS, user },
				memoryStore(),
			),
		),
	);

test("addLedgerEntryArchive refuses nobody and a person who is not an admin", async () => {
	for (const user of [undefined, { id: "ada", role: null }]) {
		expect(await ran(user)).toMatchObject({
			_tag: "Failure",
			failure: ADD_LEDGER_ENTRY_ARCHIVE_REFUSED,
		});
	}
});

test("addLedgerEntryArchive adds the row for an admin", async () => {
	expect(await ran({ id: "ada", role: ADMIN })).toMatchObject({
		_tag: "Success",
		success: { id: "one" },
	});
});
