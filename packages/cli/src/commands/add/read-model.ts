import { resolve } from "node:path";
import { readModelOptionsProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddReadModelParsed = AddArguments &
	Extract<AddForm, { kind: "read-model" }>;

export const addReadModelCommand = {
	name: "add.read-model",
	summary:
		"add a read model of a module's entity: its table, projector and test",
	usage:
		"psytogen add read-model <Module>.<name> --from <Entity> --kept inline|after|on-read|snapshot [--tables <t>] [root]",
	options: ["from", "kept", "tables"],
	parse(values, args, cwd): AddReadModelParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add read-model needs <Module>.<name>: ${addReadModelCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const options = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
			from: values.from,
			kept: values.kept ?? [],
			tables: values.tables,
		};
		const problem = readModelOptionsProblem({ ...options, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "read-model",
			...options,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddReadModelParsed>;
