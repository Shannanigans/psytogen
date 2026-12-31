import { resolve } from "node:path";
import { pageNameProblem, pageOptionsProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddPageParsed = AddArguments & Extract<AddForm, { kind: "page" }>;

export const addPageCommand = {
	name: "add.page",
	summary:
		"add a page to a client: its component, route, url, declaration and test",
	usage:
		"psytogen add page <name> --path </p> [--client <name>] [--reads <Entity>] [--tools <name>] [--streams <Module>.<flow>] [--policy <name>] [--render server|client|static] [--access <access>] [root]",
	options: [
		"path",
		"client",
		"reads",
		"tools",
		"streams",
		"policy",
		"render",
		"access",
	],
	parse(values, args, cwd): AddPageParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		if (name === undefined) {
			throw new UsageError(
				`add page needs a page name: ${addPageCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const reads = values.reads ?? [];
		const tools = values.tools ?? [];
		const streams = values.streams ?? [];
		const render = values.render ?? [];
		const policy = values.policy ?? [];
		const { path, access } = values;
		const problem =
			pageNameProblem(name, formatting) ??
			(path === undefined
				? `add page needs --path </p>: ${addPageCommand.usage}`
				: pageOptionsProblem(
						{
							name,
							path,
							...(reads[0] === undefined ? {} : { reads: reads[0] }),
							...(access === undefined ? {} : { access }),
							tools,
							...(streams[0] === undefined ? {} : { streams: streams[0] }),
							...(policy[0] === undefined ? {} : { policy: policy[0] }),
							...(render[0] === undefined ? {} : { render: render[0] }),
							...formatting,
						},
						reads.length,
						streams.length,
						render.length,
						policy.length,
					));
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "page",
			name,
			path,
			reads,
			tools,
			streams,
			render,
			policy,
			access,
			client: values.client,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddPageParsed>;
