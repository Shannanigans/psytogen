import { service } from "@psytogen/flow";
import { THEME_PROPERTIES, writtenPage } from "@psytogen/observatory/model";
import { Effect, Schema } from "effect";
import { diffText } from "../diff-text.js";
import { outFile } from "../gateways/outFile.js";
import { refsDiffed } from "../gateways/refsDiffed.js";
import { writtenBuilt } from "../gateways/writtenBuilt.js";
import { MAPPING_OPTIONS, TERMINAL } from "../inputs.js";
import { themesOf } from "../themes.js";
import { writtenDiff } from "../written.js";

export const diff = service({
	name: "diff",
	description:
		"A project's map at two commits and the difference from the first to the second, written to a file when one is named.",
	input: Schema.Struct({
		root: Schema.String,
		refA: Schema.String,
		refB: Schema.String,
		options: MAPPING_OPTIONS,
		format: Schema.String,
		out: Schema.optional(Schema.String),
		terminal: TERMINAL,
	}),
	run: (input) =>
		Effect.gen(function* () {
			const built =
				input.format === "html" ? yield* writtenBuilt(input.root) : undefined;
			const differs = yield* refsDiffed(
				input.root,
				input.refA,
				input.refB,
				input.options,
			);
			const text =
				built === undefined
					? diffText(differs, input.format, input.terminal)
					: writtenPage(
							built,
							writtenDiff(differs, themesOf(built.themes, THEME_PROPERTIES)),
						);
			if (input.out !== undefined) yield* outFile(input.out, text);
			return { text };
		}),
});
