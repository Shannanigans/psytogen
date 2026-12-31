import { resolve } from "node:path";
import { flowNameProblem, moduleNameProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddEvalParsed = AddArguments & Extract<AddForm, { kind: "eval" }>;

export const addEvalCommand = {
	name: "add.eval",
	summary: "add an eval of a flow: its history, cut at a point and run forward",
	usage: "psytogen add eval <Module>.<flow> [root]",
	options: [],
	parse(_values, args, cwd): AddEvalParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add eval needs <Module>.<flow>: ${addEvalCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const module = name.slice(0, dot);
		const flow = name.slice(dot + 1);
		const problem =
			moduleNameProblem(module, formatting) ??
			flowNameProblem(flow, formatting);
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "eval",
			module,
			flow,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddEvalParsed>;
