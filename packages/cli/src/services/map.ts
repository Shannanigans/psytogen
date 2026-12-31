import { refuse, service } from "@psytogen/flow";
import {
	around,
	THEME_PROPERTIES,
	writtenPage,
} from "@psytogen/observatory/model";
import { Effect, Schema } from "effect";
import { evalsHeld } from "../gateways/evalsHeld.js";
import { mappedProject } from "../gateways/mappedProject.js";
import { outFile } from "../gateways/outFile.js";
import { testsBeside } from "../gateways/testsBeside.js";
import { writtenBuilt } from "../gateways/writtenBuilt.js";
import { MAPPING_OPTIONS, TERMINAL } from "../inputs.js";
import { aroundText, mapText } from "../mapping.js";
import { themesOf } from "../themes.js";
import { writtenMap } from "../written.js";

export const map = service({
	name: "map",
	description:
		"A project's manifest as JSON, its text render and site map, or its page, or the slice around one part as JSON or text, written to a file when one is named.",
	input: Schema.Struct({
		root: Schema.String,
		options: MAPPING_OPTIONS,
		format: Schema.String,
		out: Schema.optional(Schema.String),
		around: Schema.optional(Schema.String),
		terminal: TERMINAL,
	}),
	run: (input) =>
		Effect.gen(function* () {
			const { manifest, output } = yield* mappedProject(
				input.root,
				input.options,
			);
			let text: string;
			if (input.around !== undefined) {
				const found = around(manifest, input.around, output);
				if ("nearest" in found) {
					return yield* refuse(
						`--around names no part "${input.around}"; the nearest: ${found.nearest.join(", ")}`,
						"name a part as the map does, <Module>.<name>, or give its id",
						"not found",
					);
				}
				if ("several" in found) {
					return yield* refuse(
						`--around "${input.around}" names ${found.several.length} parts: ${found.several.join(", ")}; give one id`,
						"give one of the ids",
						"invalid",
					);
				}
				const tests = yield* testsBeside(input.root, found.slice.files);
				text = aroundText(
					found.slice,
					found.model,
					tests,
					input.format,
					input.terminal,
				);
			} else if (input.format === "html") {
				const built = yield* writtenBuilt(input.root);
				const evals = yield* evalsHeld(
					input.root,
					manifest,
					output.report.unaccepted ?? [],
				);
				text = writtenPage(
					built,
					writtenMap(
						manifest,
						output,
						themesOf(built.themes, THEME_PROPERTIES),
						evals,
					),
				);
			} else {
				text = mapText(manifest, output, input.format, input.terminal);
			}
			if (input.out !== undefined) yield* outFile(input.out, text);
			return { text };
		}),
});
