import { resolve } from "node:path";
import { flowNameProblem, moduleNameProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddFlowParsed = AddArguments & Extract<AddForm, { kind: "flow" }>;

export const addFlowCommand = {
	name: "add.flow",
	summary:
		"add a flow to a module, with its procedures and tests, and the worker",
	usage:
		"psytogen add flow <Module>.<name> [--start-only] [--on <kind>] [root]",
	options: ["start-only", "on"],
	parse(values, args, cwd): AddFlowParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add flow needs <Module>.<name>: ${addFlowCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const module = name.slice(0, dot);
		const flowName = name.slice(dot + 1);
		const problem =
			moduleNameProblem(module, formatting) ??
			flowNameProblem(flowName, formatting);
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "flow",
			module,
			name: flowName,
			...(values["start-only"] === true ? { startOnly: true as const } : {}),
			...(values.on === undefined ? {} : { on: values.on }),
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddFlowParsed>;
