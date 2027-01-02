import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { personIn } from "../resume.js";
import { runResume } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneFlowId, oneOf, UsageError } from "./parse.js";

export type ResumeParsed = {
	help: false;
	command: "resume";
	target: string;
	by: string | undefined;
	database: string | undefined;
	format: TextOrJson;
};

export const resumeCommand = {
	name: "resume",
	summary:
		"resume a held flow instance, or an agent type's, recording who resumed",
	usage:
		"psytogen resume <flow id>|<Module>.<agent type> [--by user:<id>] [--database <url>] [--format text|json]",
	options: ["by", "database", "format"],
	parse(values, args): ResumeParsed {
		const [target, ...more] = args;
		if (target === undefined || more.length > 0) {
			throw new UsageError(oneFlowId("resume", args, resumeCommand.usage));
		}
		if (values.by !== undefined && personIn(values.by) === undefined) {
			throw new UsageError(
				`resume's --by must be a person's party id, user:<id>: ${resumeCommand.usage}`,
			);
		}
		return {
			help: false,
			command: "resume",
			target,
			by: values.by,
			database: values.database,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
		};
	},
	run: runResume,
} satisfies CommandRecord<ResumeParsed>;
