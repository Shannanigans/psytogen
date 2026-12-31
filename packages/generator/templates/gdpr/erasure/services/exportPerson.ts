import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import {
	askedOf,
	begunAt,
	ExportInput,
	exportedOf,
	given,
	NO_PAGE,
	reached,
} from "../exporting.ts";
import { holdings } from "../holdings.ts";
import { EXPORT_PERSON_REFUSED, mayExportPerson } from "../rule.ts";

// psytogen:imports

export const exportPerson = service({
	name: "exportPerson",
	description:
		"Hands an admin what the project holds of a person, by their account's id, as exported hands it to the person; of one erased, what is kept alone. An agent is refused, whoever it acts for.",
	input: Schema.Struct({
		...ExportInput.fields,
		person: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,128}$/)),
	}),
	run: ({ person, ...page }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.source === "agent" || !mayExportPerson(caller)) {
				return yield* refuse(
					EXPORT_PERSON_REFUSED.reason,
					EXPORT_PERSON_REFUSED.next,
				);
			}
			const begun = begunAt(page, Object.keys(holdings));
			if (begun === undefined) {
				return yield* refuse(NO_PAGE.reason, NO_PAGE.next, "invalid");
			}
			let so = begun;
			for (const [name, holding] of Object.entries(holdings)) {
				so = reached(so, name);
				if (so.reading) {
					so = given(so, name, yield* holding.read(person, askedOf(so, false)));
				}
			}
			return exportedOf(person, so);
		}),
});
