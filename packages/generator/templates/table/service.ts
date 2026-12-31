import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { ADD_{{NAME}}_REFUSED, mayAdd{{Name}} } from "../rule.ts";
import { insert{{Name}} } from "../tables/{{name}}.ts";

export const add{{Name}} = service({
	name: "add{{Name}}",
	description: "Adds a row to {{table}} unless its id is held.",
	input: Schema.Struct({ id: Schema.String, text: Schema.String }),
	run: ({ id, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayAdd{{Name}}(caller)) {
				return yield* refuse(ADD_{{NAME}}_REFUSED.reason, ADD_{{NAME}}_REFUSED.next);
			}
			const by = caller.user?.id ?? null;
			yield* insert{{Name}}([{ id, text, by }]);
			return { id };
		}),
});
