import { refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { journalAt } from "../gateways/journalAt.js";
import { journalVersions } from "../gateways/journalVersions.js";
import { mappedProject } from "../gateways/mappedProject.js";
import { packageVersions } from "../gateways/packageVersions.js";
import { TEXT_OR_JSON } from "../inputs.js";

export const versions = service({
	name: "versions",
	description:
		"The journal's facts counted at each version of each kind a project's facts.ts declares, each flow's open instances counted at each version beside the versions its code states, with those that failed at another than its current one, and whether a fact's version is unreadable.",
	input: Schema.Struct({
		root: Schema.String,
		service: Schema.optional(Schema.String),
		database: Schema.optional(Schema.String),
		shell: Schema.optional(Schema.String),
		format: Schema.Literals(TEXT_OR_JSON),
	}),
	run: (input) =>
		Effect.gen(function* () {
			const { manifest, output } = yield* mappedProject(input.root, {
				service: input.service,
			});
			const url = yield* journalAt(
				input.database,
				input.shell,
				input.root,
				manifest,
			);
			if (url === undefined) {
				return yield* refuse(
					"versions needs a database: --database <url>, DATABASE_URL in the shell, or, where the project has a journal, DATABASE_URL in the project root's .env",
					"name the journal's database",
					"invalid",
				);
			}
			const packages = yield* packageVersions(input.root, manifest);
			return yield* journalVersions(
				manifest,
				output,
				url,
				input.format,
				packages,
			);
		}),
});
