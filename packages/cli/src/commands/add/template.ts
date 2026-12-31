import { resolve } from "node:path";
import {
	type AddTemplateOptions,
	templateOptionsProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddTemplateParsed = AddArguments &
	Extract<AddForm, { kind: "template" }>;

export const addTemplateCommand = {
	name: "add.template",
	summary: "add a template to a module: its text, its slots and a test",
	usage: "psytogen add template <Module>.<name> [root]",
	options: [],
	parse(_values, args, cwd): AddTemplateParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add template needs <Module>.<name>: ${addTemplateCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const template: AddTemplateOptions = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
		};
		const problem = templateOptionsProblem({ ...template, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "template",
			template,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddTemplateParsed>;
