import { resolve } from "node:path";
import { type AddPortOptions, portOptionsProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddPortParsed = AddArguments & Extract<AddForm, { kind: "port" }>;

export const addPortCommand = {
	name: "add.port",
	summary:
		"add a port to a module, its first adapter and the gateway binding it",
	usage: "psytogen add port <Module>.<name> [root]",
	options: [],
	parse(_values, args, cwd): AddPortParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add port needs <Module>.<name>: ${addPortCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const port: AddPortOptions = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
		};
		const problem = portOptionsProblem({ ...port, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "port",
			port,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddPortParsed>;
