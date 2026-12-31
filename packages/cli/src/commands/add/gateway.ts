import { resolve } from "node:path";
import {
	type AddGatewayOptions,
	gatewayOptionsProblem,
} from "@psytogen/generator";
import { WEBHOOK_SCHEMES } from "@psytogen/mapper";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import {
	type AddArguments,
	formattingAt,
	oneOf,
	UsageError,
} from "../parse.js";

export type AddGatewayParsed = AddArguments &
	Extract<AddForm, { kind: "gateway" }>;

export const addGatewayCommand = {
	name: "add.gateway",
	summary: "add a gateway to a module, which its services reach outside by",
	usage:
		"psytogen add gateway <Module>.<name> --reaches <system> [options] [root]",
	options: ["reaches", "delivers", "receives", "mcp"],
	parse(values, args, cwd): AddGatewayParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add gateway needs <Module>.<name>: ${addGatewayCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		if (values.reaches === undefined) {
			throw new UsageError(
				`add gateway needs --reaches <system>, the system outside the project it reaches, such as git or a payments API: ${addGatewayCommand.usage}`,
			);
		}
		const gateway: AddGatewayOptions = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
			reaches: values.reaches,
			...(values.delivers === true ? { delivers: true as const } : {}),
			...(values.receives === undefined
				? {}
				: { receives: oneOf("receives", values.receives, WEBHOOK_SCHEMES) }),
			...(values.mcp === undefined ? {} : { mcp: values.mcp }),
		};
		const problem = gatewayOptionsProblem({ ...gateway, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "gateway",
			gateway,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddGatewayParsed>;
