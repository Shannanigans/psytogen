import { resolve } from "node:path";
import { type AddTableOptions, tableOptionsProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddTableParsed = AddArguments & Extract<AddForm, { kind: "table" }>;

export const addTableCommand = {
	name: "add.table",
	summary: "add an ordinary table to a module, with its service",
	usage: "psytogen add table <Module>.<name> [root]",
	options: [],
	parse(_values, args, cwd): AddTableParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add table needs <Module>.<name>: ${addTableCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const table: AddTableOptions = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
		};
		const problem = tableOptionsProblem({ ...table, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "table",
			table,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddTableParsed>;
