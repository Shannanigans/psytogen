import type { AddForm } from "../../inputs.js";
import { runAddWaysOfWorking } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddWaysOfWorkingParsed = AddArguments &
	Extract<AddForm, { kind: "ways-of-working" }>;

export const addWaysOfWorkingCommand = {
	name: "add.ways-of-working",
	summary:
		"write docs/, the way of working: its documents, board and brief template",
	usage: "psytogen add ways-of-working [root]",
	options: [],
	parse(_values, args): AddWaysOfWorkingParsed {
		const [docsRoot, ...extra] = args;
		if (extra.length > 0) {
			throw new UsageError(`unexpected argument "${extra[0]}"`);
		}
		const root = docsRoot ?? ".";
		return { help: false, command: "add", kind: "ways-of-working", root };
	},
	run: runAddWaysOfWorking,
} satisfies CommandRecord<AddWaysOfWorkingParsed>;
