import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import {
	ADD_LEDGER_ENTRY_ARCHIVE_REFUSED,
	mayAddLedgerEntryArchive,
} from "../rule.ts";
import { insertLedgerEntryArchive } from "../tables/ledgerEntryArchive.ts";

export const addLedgerEntryArchive = service({
	name: "addLedgerEntryArchive",
	description: "Adds a row to ledger_entry_archive unless its id is held.",
	input: Schema.Struct({ id: Schema.String, text: Schema.String }),
	run: ({ id, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayAddLedgerEntryArchive(caller)) {
				return yield* refuse(
					ADD_LEDGER_ENTRY_ARCHIVE_REFUSED.reason,
					ADD_LEDGER_ENTRY_ARCHIVE_REFUSED.next,
				);
			}
			const by = caller.user?.id ?? null;
			yield* insertLedgerEntryArchive([{ id, text, by }]);
			return { id };
		}),
});
