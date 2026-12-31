import { posix } from "node:path";
import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { driftText, releasesOf } from "../drift.js";
import { recipeRead } from "../gateways/recipeRead.js";
import { recipeReplayed } from "../gateways/recipeReplayed.js";
import {
	ADDS_AFTER_A_CHANGE,
	ENVIRONMENT,
	TERMINAL,
	TEXT_OR_JSON,
} from "../inputs.js";
import { RECIPE, recipeCommands } from "../recipe.js";

export const drift = service({
	name: "drift",
	description:
		"The project's recipe replayed by this release into a directory of its own, and each file it writes that the project changed or lacks: the text drift prints.",
	input: Schema.Struct({
		root: Schema.String,
		given: Schema.String,
		release: Schema.UndefinedOr(Schema.String),
		releaseGiven: Schema.UndefinedOr(Schema.String),
		keep: Schema.Boolean,
		format: Schema.Literals(TEXT_OR_JSON),
		terminal: TERMINAL,
		env: Schema.optional(ENVIRONMENT),
	}),
	run: (input) =>
		Effect.gen(function* () {
			const recipe = posix.join(input.given, RECIPE);
			const text = yield* recipeRead(input.root);
			if (text === undefined) {
				return yield* refuse(
					`${recipe} is not there: drift replays the commands a project's recipe holds`,
					"run it on a project psytogen new wrote",
					"invalid",
				);
			}
			const read = recipeCommands(text);
			if ("unread" in read) {
				return yield* refuse(
					`${recipe}:${read.unread} is no command as the recipe writes one: a release, then the command's words, each plain or in single quotes`,
					"write the line as the command line writes it, and run drift again",
					"invalid",
				);
			}
			if (read.commands[0]?.words[0] !== "new") {
				return yield* refuse(
					`${recipe} opens with no new: it was begun after the project was written`,
					"write the commands that wrote the project above its first, in order, and run drift again",
					"invalid",
				);
			}
			const foreign = read.commands
				.slice(1)
				.find((command) => command.words[0] !== "add");
			if (foreign !== undefined) {
				return yield* refuse(
					`${recipe}:${foreign.line} (${foreign.text}) is no add: drift replays new, then the adds, and runs no other line`,
					"remove the line, and run drift again",
					"invalid",
				);
			}
			const replayed = yield* recipeReplayed(
				input.root,
				read.commands.filter(
					({ words: [command, kind = ""] }) =>
						command !== "add" || !ADDS_AFTER_A_CHANGE.has(kind),
				),
				input.release,
				input.env,
				input.keep,
			);
			if ("refused" in replayed) {
				const { command, said } = replayed.refused;
				return yield* refuse(
					[
						`${recipe}:${command.line} (${command.text}) is refused: ${input.release === undefined ? said : said.split(input.release).join(input.releaseGiven)}`,
						...(replayed.kept === undefined ? [] : [`kept: ${replayed.kept}`]),
					].join("\n"),
					"edit the line, or give --psytogen a release of this build, and run drift again",
					"invalid",
				);
			}
			return driftText(
				{
					recipe: {
						commands: read.commands.length,
						writtenBy: releasesOf(read.commands),
					},
					...replayed.compared,
					...(replayed.kept === undefined ? {} : { kept: replayed.kept }),
				},
				input.format,
				input.terminal,
			);
		}),
});
