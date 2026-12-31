import { resolve } from "node:path";
import {
	flowNameProblem,
	modelNameProblem,
	moduleNameProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddAgentTypeParsed = AddArguments &
	Extract<AddForm, { kind: "agent-type" }>;

export const addAgentTypeCommand = {
	name: "add.agent-type",
	summary:
		"add an agent type to a module: a flow that asks a model for the agent",
	usage: "psytogen add agent-type <Module>.<name> [--model <name>] [root]",
	options: ["model"],
	parse(values, args, cwd): AddAgentTypeParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add agent-type needs <Module>.<name>: ${addAgentTypeCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const module = name.slice(0, dot);
		const agentTypeName = name.slice(dot + 1);
		const problem =
			moduleNameProblem(module, formatting) ??
			flowNameProblem(agentTypeName, formatting) ??
			(values.model === undefined ? undefined : modelNameProblem(values.model));
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "agent-type",
			module,
			name: agentTypeName,
			model: values.model,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddAgentTypeParsed>;
