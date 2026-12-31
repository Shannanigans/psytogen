import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { sideRead } from "../gateways/sideRead.js";
import { MAPPING_OPTIONS } from "../inputs.js";

export const mapAt = service({
	name: "mapAt",
	description:
		"The project's map and check at a commit, or in a worktree as it stands, as psytogen diff reads one, run in a child process bounded in time, heap and output.",
	input: Schema.Struct({
		root: Schema.String,
		ref: Schema.String,
		options: MAPPING_OPTIONS,
	}),
	run: ({ root, ref, options }) =>
		Effect.gen(function* () {
			return yield* sideRead(root, ref, options);
		}),
});
