import { resolve } from "node:path";
import {
	type AddServiceOptions,
	serviceOptionsProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddServiceParsed = AddArguments &
	Extract<AddForm, { kind: "service" }>;

export const addServiceCommand = {
	name: "add.service",
	summary: "add a service to a module, which any surface offers in one line",
	usage:
		"psytogen add service <Module>.<name> [--access role:<name>] [--stream] [root]",
	options: ["access", "stream"],
	parse(values, args, cwd): AddServiceParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add service needs <Module>.<name>: ${addServiceCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const service: AddServiceOptions = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
			...(values.access === undefined ? {} : { access: values.access }),
			...(values.stream === true ? { stream: true } : {}),
		};
		const problem = serviceOptionsProblem({ ...service, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "service",
			service,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddServiceParsed>;
