import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddPoliciesParsed = AddArguments &
	Extract<AddForm, { kind: "policies" }>;

export const addPoliciesCommand = {
	name: "add.policies",
	summary:
		"add the policies a project puts to its people, which anyone may read",
	usage: "psytogen add policies [root]",
	options: [],
	parse(_values, args): AddPoliciesParsed {
		const [root, ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		return {
			help: false,
			command: "add",
			kind: "policies",
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddPoliciesParsed>;
