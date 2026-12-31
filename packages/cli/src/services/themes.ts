import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { themeFiles } from "../gateways/themeFiles.js";
import { themesOf } from "../themes.js";

export const themes = service({
	name: "themes",
	description:
		"Each theme file of the project's, the user's and Psytogen's places, a name once from the nearest, as its known properties alone.",
	input: Schema.Struct({
		directories: Schema.Struct({
			project: Schema.String,
			user: Schema.String,
			psytogen: Schema.String,
		}),
		properties: Schema.Array(Schema.String),
	}),
	run: ({ directories, properties }) =>
		Effect.gen(function* () {
			const files = yield* themeFiles(directories);
			return themesOf(files, properties);
		}),
});
