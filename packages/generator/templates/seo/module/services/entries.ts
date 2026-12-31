import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";

export type Entry = {
	readonly id: string;
	readonly title: string;
	readonly lastmod: string;
};

export const entries = service({
	name: "entries",
	description:
		"Lists what the module shows the public site: each entry's id, title and last change.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const listed: readonly Entry[] = [];
			return listed;
		}),
});
