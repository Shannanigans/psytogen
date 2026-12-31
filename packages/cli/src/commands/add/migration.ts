import { resolve } from "node:path";
import {
	flowNameProblem,
	fromProblem,
	moduleNameProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddMigrationParsed = AddArguments &
	Extract<AddForm, { kind: "migration" }>;

export const addMigrationCommand = {
	name: "add.migration",
	summary:
		"add a flow's migration from an older version: its function and its test",
	usage: "psytogen add migration <Module>.<flow> --from <version> [root]",
	options: ["from"],
	parse(values, args, cwd): AddMigrationParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add migration needs <Module>.<flow>: ${addMigrationCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const module = name.slice(0, dot);
		const flow = name.slice(dot + 1);
		const problem =
			moduleNameProblem(module, formatting) ??
			flowNameProblem(flow, formatting) ??
			fromProblem(values.from);
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "migration",
			module,
			flow,
			from: values.from,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddMigrationParsed>;
