import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddGdprParsed = AddArguments & Extract<AddForm, { kind: "gdpr" }>;

export const addGdprCommand = {
	name: "add.gdpr",
	summary:
		"add GDPR support to a project with sign-in: who accepted which policy",
	usage: "psytogen add gdpr [root]",
	options: [],
	parse(_values, args): AddGdprParsed {
		const [root, ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "add",
			kind: "gdpr",
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddGdprParsed>;
