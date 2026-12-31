import { resolve } from "node:path";
import { moduleNameProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddModuleParsed = AddArguments &
	Extract<AddForm, { kind: "module" }>;

export const addModuleCommand = {
	name: "add.module",
	summary: "add a declared module, its router and its rule, and register it",
	usage: "psytogen add module <Name> [root]",
	options: [],
	parse(_values, args, cwd): AddModuleParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		if (name === undefined) {
			throw new UsageError(
				`add module needs a module name: ${addModuleCommand.usage}`,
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
			kind: "module",
			name,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddModuleParsed>;
