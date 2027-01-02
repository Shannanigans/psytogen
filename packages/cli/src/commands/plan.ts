import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { runPlan } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneOf, UsageError } from "./parse.js";

export type PlanParsed = {
	help: false;
	command: "plan";
	root: string;
	database: string | undefined;
	format: TextOrJson;
	leaveWaiting: readonly string[];
	safeChanges: readonly string[];
	stayPaused: string | undefined;
	whyFailed: boolean;
	markUndone: boolean;
};

export const planCommand = {
	name: "plan",
	summary: "what a deploy of this code would meet, and whether it may go ahead",
	options: [
		"database",
		"format",
		"leave-waiting",
		"safe-change",
		"stay-paused",
		"why-failed",
		"mark-undone",
	],
	parse(values, args): PlanParsed {
		const [root = ".", ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const whyFailed = values["why-failed"] ?? false;
		if (
			whyFailed &&
			(values["leave-waiting"] ??
				values["safe-change"] ??
				values["stay-paused"]) !== undefined
		)
			throw new UsageError(
				"--why-failed plans nothing, so it takes --database and --mark-undone alone",
			);
		return {
			help: false,
			command: "plan",
			root,
			database: values.database,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
			leaveWaiting: values["leave-waiting"] ?? [],
			safeChanges: values["safe-change"] ?? [],
			stayPaused: values["stay-paused"],
			whyFailed,
			markUndone: values["mark-undone"] ?? false,
		};
	},
	run: runPlan,
} satisfies CommandRecord<PlanParsed>;
