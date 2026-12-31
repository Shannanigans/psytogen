import { Caller, refuse, service } from "@psytogen/flow";
import { Effect } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { list{{Name}} } from "../readModels/{{name}}.ts";
import { LIST_ALL_REFUSED, mayListAll } from "../rule.ts";

export const {{name}}List = service({
	name: "{{name}}List",
	description:
		"Lists the rows of the read model {{name}} by key, a page at a time (before: the next a full page answers): each {{Entity}}'s state and the seq of the last fact folded into it.",
	input: PageInput,
	run: (page) =>
		Effect.gen(function* () {
			if (!mayListAll(yield* Caller)) {
				return yield* refuse(LIST_ALL_REFUSED.reason, LIST_ALL_REFUSED.next);
			}
			return yield* list{{Name}}(pageOf(page));
		}),
});
