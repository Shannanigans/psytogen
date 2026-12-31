import { resolve } from "node:path";
import { moduleNameProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddEntityParsed = AddArguments &
	Extract<AddForm, { kind: "entity" }>;

export const addEntityCommand = {
	name: "add.entity",
	summary: "add an entity's core, its facts, fold and repository, to a module",
	usage: "psytogen add entity <Module> [root]",
	options: [],
	parse(_values, args, cwd): AddEntityParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		if (name === undefined) {
			throw new UsageError(
				`add entity needs a module name: ${addEntityCommand.usage}`,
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
			kind: "entity",
			name,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddEntityParsed>;
