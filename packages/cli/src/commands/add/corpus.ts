import { resolve } from "node:path";
import {
	corpusNameProblem,
	corpusReadProblem,
	corpusWriteProblem,
	dimsProblem,
} from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, formattingAt, UsageError } from "../parse.js";

export type AddCorpusParsed = AddArguments &
	Extract<AddForm, { kind: "corpus" }>;

export const addCorpusCommand = {
	name: "add.corpus",
	summary:
		"add a corpus module: its documents, an index of chunks and its retrieval",
	usage:
		"psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root]",
	options: ["read", "write", "dims"],
	parse(values, args, cwd): AddCorpusParsed {
		const [name, root, ...more] = args;
		const formatting = formattingAt(resolve(cwd, root ?? "."));
		if (name === undefined) {
			throw new UsageError(
				`add corpus needs <Module>: ${addCorpusCommand.usage}`,
			);
		}
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const problem =
			corpusNameProblem(name, formatting) ??
			(values.dims === undefined ? undefined : dimsProblem(values.dims)) ??
			(values.read === undefined
				? undefined
				: corpusReadProblem(values.read)) ??
			(values.write === undefined
				? undefined
				: corpusWriteProblem(values.write));
		if (problem !== undefined) throw new UsageError(problem);
		return {
			help: false,
			command: "add",
			kind: "corpus",
			module: name,
			dims: values.dims === undefined ? undefined : Number(values.dims),
			read: values.read,
			write: values.write,
			root: root ?? ".",
		};
	},
	run: runAdd,
} satisfies CommandRecord<AddCorpusParsed>;
