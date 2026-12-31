import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddFilesParsed = AddArguments & Extract<AddForm, { kind: "files" }>;

export const addFilesCommand = {
	name: "add.files",
	summary: "add the store that keeps a person's files through the S3 API",
	usage: "psytogen add files [root]",
	options: [],
	parse(_values, args): AddFilesParsed {
		const [root, ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "add",
			kind: "files",
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddFilesParsed>;
