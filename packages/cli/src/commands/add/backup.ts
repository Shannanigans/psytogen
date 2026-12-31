import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddBackupParsed = AddArguments &
	Extract<AddForm, { kind: "backup" }>;

export const addBackupCommand = {
	name: "add.backup",
	summary: "add copies of the database, taken on a schedule and restored",
	usage: "psytogen add backup [root]",
	options: [],
	parse(_values, args): AddBackupParsed {
		const [root, ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "add",
			kind: "backup",
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddBackupParsed>;
