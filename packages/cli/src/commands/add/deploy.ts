import { SUPPLIED_TARGET, targetProblem } from "@psytogen/generator";
import type { AddForm } from "../../inputs.js";
import { type Io, runAdd } from "../../run.js";
import type { CommandRecord } from "../index.js";
import { type AddArguments, UsageError } from "../parse.js";

export type AddDeployParsed = AddArguments &
	Extract<AddForm, { kind: "deploy" }>;

async function runAddDeploy(
	parsed: AddDeployParsed,
	io: Io,
	line: readonly string[],
): Promise<number> {
	if (parsed.target !== "") return runAdd(parsed, io, line);
	const answer = await io.ask?.(
		`Which provider? ${SUPPLIED_TARGET}, or the name of one whose adapter you will write; Enter for ${SUPPLIED_TARGET}: `,
	);
	const target = answer?.trim() || SUPPLIED_TARGET;
	const problem =
		answer === undefined
			? `add deploy needs --target <provider>: ${SUPPLIED_TARGET}, or the name of one whose adapter you will write`
			: targetProblem(target);
	if (problem !== undefined) {
		io.stderr.write(`psytogen: ${problem}\n`);
		return 2;
	}
	return runAdd({ ...parsed, target }, io, [...line, "--target", target]);
}

export const addDeployCommand = {
	name: "add.deploy",
	summary: "add a project's image and the port a provider deploys it by",
	usage: "psytogen add deploy --target <provider> [root]",
	options: ["target"],
	parse(values, args): AddDeployParsed {
		const [root, ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const target = values.target;
		if (target !== undefined) {
			const problem = targetProblem(target);
			if (problem !== undefined) throw new UsageError(problem);
		}
		return {
			help: false,
			command: "add",
			kind: "deploy",
			target: target ?? "",
			root: root ?? ".",
		};
	},
	run: runAddDeploy,
} satisfies CommandRecord<AddDeployParsed>;
