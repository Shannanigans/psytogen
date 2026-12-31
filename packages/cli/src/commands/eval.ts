import { evalTarget } from "../eval.js";
import { runEvalCommand } from "../run.js";
import type { CommandRecord } from "./index.js";
import { UsageError } from "./parse.js";

export type EvalParsed = {
	help: false;
	command: "eval";
	module: string;
	eval: string;
	case: string | undefined;
	point: string | undefined;
	change: string | undefined;
	accept: boolean;
	acceptRun: string | undefined;
	root: string;
};

export const evalCommand = {
	name: "eval",
	summary:
		"run an eval's cases at its points under its changes, only when asked",
	usage:
		"psytogen eval <Module>.<eval>[/<case>][:<point>] [--change <name>] [--accept | --accept-run <file>] [root]",
	options: ["change", "accept", "accept-run"],
	parse(values, args): EvalParsed {
		const [target, root = ".", ...more] = args;
		const named = target === undefined ? undefined : evalTarget(target);
		if (named === undefined || more.length > 0) {
			throw new UsageError(
				`eval needs <Module>.<eval>[/<case>][:<point>]: ${evalCommand.usage}`,
			);
		}
		const acceptRun = values["accept-run"];
		if (
			acceptRun !== undefined &&
			(named.case !== undefined ||
				named.point !== undefined ||
				values.change !== undefined ||
				values.accept !== undefined)
		) {
			throw new UsageError(
				"--accept-run takes the run's own case, point and change: give no /<case>, :<point>, --change or --accept",
			);
		}
		return {
			help: false,
			command: "eval",
			module: named.module,
			eval: named.eval,
			case: named.case,
			point: named.point,
			change: values.change,
			accept: values.accept === true,
			acceptRun,
			root,
		};
	},
	run: runEvalCommand,
} satisfies CommandRecord<EvalParsed>;
