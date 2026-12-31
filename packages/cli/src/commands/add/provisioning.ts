import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddProvisioningParsed = AddArguments &
	Extract<AddForm, { kind: "provisioning" }>;

export const addProvisioningCommand = {
	name: "add.provisioning",
	summary:
		"add the commands that make a user and give a role, and their services",
	usage: "psytogen add provisioning [root]",
	options: [],
	parse(_values, args): AddProvisioningParsed {
		const [root, ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "add",
			kind: "provisioning",
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddProvisioningParsed>;
