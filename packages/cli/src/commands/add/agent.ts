import { agentAccessProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddAgentParsed = AddArguments & Extract<AddForm, { kind: "agent" }>;

export const addAgentCommand = {
	name: "add.agent",
	summary: "add the agents an admin records, once a project: the module Agent",
	usage: "psytogen add agent [--access signed-in|role:<name>] [root]",
	options: ["access"],
	parse(values, args): AddAgentParsed {
		const [agentRoot, ...extra] = args;
		if (extra.length > 0) {
			throw new UsageError(`unexpected argument "${extra[0]}"`);
		}
		const problem =
			values.access === undefined
				? undefined
				: agentAccessProblem(values.access);
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "agent",
			access: values.access,
			root: agentRoot ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddAgentParsed>;
