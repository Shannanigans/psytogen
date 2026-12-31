import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { ADD_NOTE_REFUSED, mayAddNote } from "../rule.ts";
import { insertNote } from "../tables/note.ts";

export const addNote = service({
	name: "addNote",
	description: "Adds a row to note unless its id is held.",
	input: Schema.Struct({ id: Schema.String, text: Schema.String }),
	run: ({ id, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayAddNote(caller)) {
				return yield* refuse(ADD_NOTE_REFUSED.reason, ADD_NOTE_REFUSED.next);
			}
			const by = caller.user?.id ?? null;
			yield* insertNote([{ id, text, by }]);
			return { id };
		}),
});
