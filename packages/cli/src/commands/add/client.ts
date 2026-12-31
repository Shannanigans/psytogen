import {
	baseProblem,
	clientFormProblem,
	clientNameProblem,
	formsList,
} from "@psytogen/generator";
import type { ClientForm } from "@psytogen/mapper";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddClientParsed = AddArguments &
	Extract<AddForm, { kind: "client" }>;

export function clientOptions(
	command: string,
	name: string,
	values: { kind?: string | undefined; base?: string | undefined },
): { client: string; form: ClientForm; base: string } {
	const named = clientNameProblem(name);
	if (named !== undefined) throw new UsageError(named);
	if (values.kind === undefined || values.kind === "") {
		throw new UsageError(
			`${command} needs --kind <form>; the forms are ${formsList()}`,
		);
	}
	const problem = clientFormProblem("--kind", values.kind);
	if (problem !== undefined) throw new UsageError(problem);
	if (values.base === undefined || values.base === "") {
		throw new UsageError(
			`${command} needs --base </p>: the path the client's pages begin with, / for the site's root`,
		);
	}
	const base = baseProblem(values.base);
	if (base !== undefined) throw new UsageError(base);
	return { client: name, form: values.kind as ClientForm, base: values.base };
}

export const addClientCommand = {
	name: "add.client",
	summary: "add a named client of the form spa or ssr, at a base, declared",
	usage: "psytogen add client <name> --kind <form> --base </p> [root]",
	options: ["kind", "base"],
	parse(values, args): AddClientParsed {
		const [name, clientRoot, ...extra] = args;
		if (name === undefined) {
			throw new UsageError(
				`add client needs a client name: ${addClientCommand.usage}`,
			);
		}
		if (extra.length > 0) {
			throw new UsageError(`unexpected argument "${extra[0]}"`);
		}
		return {
			help: false,
			command: "add",
			kind: "client",
			...clientOptions("add client", name, values),
			root: clientRoot ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddClientParsed>;
