import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import {
	askedOf,
	begunAt,
	ExportInput,
	exportedOf,
	given,
	isShared,
	NO_PAGE,
	reached,
	SHARED_REFUSED,
} from "../exporting.ts";
import { holdings } from "../holdings.ts";
import { EXPORT_REFUSED, mayExport } from "../rule.ts";

// psytogen:imports

export const exported = service({
	name: "exported",
	description:
		"Hands the caller everything the project holds of them, a page at a time (before: the next a page answers; ask again until none is answered, an empty page among them): each item says from which holding, its id, when, its data, and what is withheld with why.",
	input: ExportInput,
	run: (page) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayExport(caller)) {
				return yield* refuse(EXPORT_REFUSED.reason, EXPORT_REFUSED.next);
			}
			if (isShared(caller)) {
				return yield* refuse(SHARED_REFUSED.reason, SHARED_REFUSED.next);
			}
			const person = caller.user.id;
			const begun = begunAt(page, Object.keys(holdings));
			if (begun === undefined) {
				return yield* refuse(NO_PAGE.reason, NO_PAGE.next, "invalid");
			}
			let so = begun;
			for (const [name, holding] of Object.entries(holdings)) {
				so = reached(so, name);
				if (so.reading) {
					so = given(so, name, yield* holding.read(person, askedOf(so, true)));
				}
			}
			return exportedOf(person, so);
		}),
});
