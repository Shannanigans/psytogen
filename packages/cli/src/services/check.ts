import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { mappedProject } from "../gateways/mappedProject.js";
import { outFile } from "../gateways/outFile.js";
import { MAPPING_OPTIONS, TERMINAL } from "../inputs.js";
import { checkText } from "../mapping.js";

export const check = service({
	name: "check",
	description:
		"Every deviation of a project's code from its declaration, written to a file when one is named.",
	input: Schema.Struct({
		root: Schema.String,
		options: MAPPING_OPTIONS,
		format: Schema.String,
		out: Schema.optional(Schema.String),
		terminal: TERMINAL,
	}),
	run: (input) =>
		Effect.gen(function* () {
			const { output } = yield* mappedProject(input.root, input.options);
			const text = checkText(output, input.format, input.terminal);
			if (input.out !== undefined) yield* outFile(input.out, text);
			return { text, code: output.report.deviations.length > 0 ? 1 : 0 };
		}),
});
