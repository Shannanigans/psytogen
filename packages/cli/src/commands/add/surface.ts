import { resolve } from "node:path";
import {
	type AddSurfaceOptions,
	surfaceOptionsProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddSurfaceParsed = AddArguments &
	Extract<AddForm, { kind: "surface" }>;

export const addSurfaceCommand = {
	name: "add.surface",
	summary:
		"add a procedure, route, MCP tool, agent's tool or command for a service",
	usage:
		"psytogen add surface <Module>.<name> --binding <binding> [options] [root]",
	options: ["binding", "kind", "method", "path", "access", "offers", "flow"],
	parse(values, args, cwd): AddSurfaceParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		const dot = name?.indexOf(".") ?? -1;
		if (name === undefined || dot < 0) {
			throw new UsageError(
				`add surface needs <Module>.<name>: ${addSurfaceCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		if (values.binding === undefined) {
			throw new UsageError(
				`add surface needs --binding trpc, http, mcp, agent or command: ${addSurfaceCommand.usage}`,
			);
		}
		const surface: AddSurfaceOptions = {
			module: name.slice(0, dot),
			name: name.slice(dot + 1),
			binding: values.binding,
			...(values.kind === undefined ? {} : { kind: values.kind }),
			...(values.method === undefined ? {} : { method: values.method }),
			...(values.path === undefined ? {} : { path: values.path }),
			...(values.access === undefined ? {} : { access: values.access }),
			...(values.offers === undefined ? {} : { offers: values.offers }),
			...(values.flow === undefined ? {} : { flow: values.flow }),
		};
		const problem = surfaceOptionsProblem({ ...surface, ...formatting });
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "surface",
			surface,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddSurfaceParsed>;
