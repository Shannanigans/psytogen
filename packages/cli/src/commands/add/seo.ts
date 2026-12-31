import { resolve } from "node:path";
import { moduleNameProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddSeoParsed = AddArguments & Extract<AddForm, { kind: "seo" }>;

export const addSeoCommand = {
	name: "add.seo",
	summary:
		"add an ssr client's sitemap, robots.txt and feed, routes of a module",
	usage: "psytogen add seo <Module> [root]",
	options: [],
	parse(_values, args, cwd): AddSeoParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		if (name === undefined) {
			throw new UsageError(
				`add seo needs a module name: ${addSeoCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const problem = moduleNameProblem(name, formatting);
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "seo",
			module: name,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddSeoParsed>;
