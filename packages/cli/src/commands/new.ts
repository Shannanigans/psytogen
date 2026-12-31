import {
	DEFAULT_HARNESS,
	type Harness,
	harnessProblem,
	nameProblem,
} from "@psytogen/generator";
import type { ClientForm } from "@psytogen/mapper";
import { runNew } from "../run.js";
import { clientOptions } from "./add/client.js";
import type { CommandRecord } from "./index.js";
import { UsageError } from "./parse.js";

export type NewParsed = {
	help: false;
	command: "new";
	name: string;
	dir: string;
	psytogen: string | undefined;
	auth: boolean;
	server: boolean;
	client: { client: string; form: ClientForm; base: string } | undefined;
	harness: Harness;
};

export const newCommand = {
	name: "new",
	summary:
		"write a new project: its server, declaration, database, auth and docs/",
	usage: "psytogen new <name>",
	options: [
		"dir",
		"psytogen",
		"no-auth",
		"no-server",
		"client",
		"kind",
		"base",
		"harness",
	],
	parse(values, args): NewParsed {
		const [name, ...more] = args;
		if (name === undefined) {
			throw new UsageError(`new needs a project name: ${newCommand.usage}`);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const harness = values.harness ?? DEFAULT_HARNESS;
		const problem = nameProblem(name) ?? harnessProblem(harness);
		if (problem !== undefined) throw new UsageError(problem);
		if (values.client === undefined || values.client === "") {
			for (const option of ["kind", "base"] as const) {
				if (values[option] !== undefined) {
					throw new UsageError(
						`--${option} needs --client <name>: it says of which client`,
					);
				}
			}
			if (values.client === "") {
				throw new UsageError("--client needs a client name");
			}
		}
		const client =
			values.client === undefined || values.client === ""
				? undefined
				: clientOptions("new --client", values.client, values);
		const server = values["no-server"] !== true;
		if (!server && client !== undefined) {
			throw new UsageError(
				"--no-server takes no --client: a client is served by the server",
			);
		}
		return {
			help: false,
			command: "new",
			name,
			harness: harness as Harness,
			dir: values.dir ?? name,
			psytogen: values.psytogen,
			auth: server && values["no-auth"] !== true,
			server,
			client,
		};
	},
	run: runNew,
} satisfies CommandRecord<NewParsed>;
