import { resolve } from "node:path";
import {
	type AddAdapterOptions,
	adapterOptionsProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddAdapterParsed = AddArguments &
	Extract<AddForm, { kind: "adapter" }>;

export const addAdapterCommand = {
	name: "add.adapter",
	summary:
		"add an adapter to a port, held to its contract and bound with the others",
	usage: "psytogen add adapter <Module>.<port>.<name> [root]",
	options: [],
	parse(_values, args, cwd): AddAdapterParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const [module, port, adapter, ...deeper] = name?.split(".") ?? [];
		if (
			module === undefined ||
			port === undefined ||
			adapter === undefined ||
			deeper.length > 0
		) {
			throw new UsageError(
				`add adapter needs <Module>.<port>.<name>: ${addAdapterCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const options: AddAdapterOptions = { module, port, name: adapter };
		const problem = adapterOptionsProblem({ ...options, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "adapter",
			adapter: options,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddAdapterParsed>;
