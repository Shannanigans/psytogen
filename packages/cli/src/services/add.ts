import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { formProblem } from "../gateways/formProblem.js";
import { formWritten } from "../gateways/formWritten.js";
import { ADD_FORM, ENVIRONMENT } from "../inputs.js";

export const add = service({
	name: "add",
	description:
		"One form added to a project through the generator, formatted with the project's own Biome where it is installed, its line appended to the project's recipe: the lines the add prints.",
	input: Schema.Struct({
		root: Schema.String,
		service: Schema.optional(Schema.String),
		form: ADD_FORM,
		env: Schema.optional(ENVIRONMENT),
		line: Schema.Array(Schema.String),
	}),
	run: ({ root, service, form, env, line }) =>
		Effect.gen(function* () {
			if (form.kind !== "ways-of-working") {
				if (service !== "backend") {
					return yield* refuse(
						`add ${form.kind} needs the service at backend/, as psytogen new writes it; found "${service === "" ? "." : service}"`,
						"add it to a project psytogen new wrote",
						"invalid",
					);
				}
				const problem = yield* formProblem(root, form);
				if (problem !== undefined) {
					return yield* refuse(
						problem,
						"add it to a project holding what the line names",
						"invalid",
					);
				}
			}
			return yield* formWritten(root, form, env, line);
		}),
});
