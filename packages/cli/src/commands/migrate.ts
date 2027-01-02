import { partyIn } from "@psytogen/flow";
import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { runMigrate } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneFlowId, oneOf, UsageError } from "./parse.js";

export type MigrateParsed = {
	help: false;
	command: "migrate";
	target: string | undefined;
	leaveWaiting: readonly string[];
	before: string | undefined;
	to: number | undefined;
	apply: boolean;
	by: string | undefined;
	database: string | undefined;
	format: TextOrJson;
};

export const migrateCommand = {
	name: "migrate",
	summary:
		"show how a flow's older instances cross to its version; --apply does it",
	usage:
		"psytogen migrate <flow id>|<Module>.<flow>|--every [--before <step>|--to <seq>] [--apply] [--by <party id>] [--database <url>] [--format text|json]",
	options: [
		"before",
		"to",
		"apply",
		"by",
		"database",
		"format",
		"every",
		"leave-waiting",
	],
	parse(values, args): MigrateParsed {
		const [target, ...more] = args;
		const { usage } = migrateCommand;
		const leaveWaiting = values["leave-waiting"] ?? [];
		if (values.every === true) {
			if (
				target !== undefined ||
				values.before !== undefined ||
				values.to !== undefined
			)
				throw new UsageError(
					`migrate --every takes no flow, --before or --to: ${usage}`,
				);
		} else if (leaveWaiting.length > 0) {
			throw new UsageError(
				`migrate takes --leave-waiting with --every alone: ${usage}`,
			);
		} else if (target === undefined || more.length > 0) {
			throw new UsageError(oneFlowId("migrate", args, usage));
		}
		if (values.before !== undefined && values.to !== undefined) {
			throw new UsageError(
				`migrate takes --before or --to, not both: ${usage}`,
			);
		}
		if (values.to !== undefined && !/^[1-9]\d{0,14}$/.test(values.to)) {
			throw new UsageError(
				`migrate's --to must be the seq of a fact, a whole number of 1 or more: ${usage}`,
			);
		}
		if (values.by !== undefined && partyIn(values.by) === undefined) {
			throw new UsageError(
				`migrate's --by must be a party id, <kind>:<name> such as user:<id>: ${usage}`,
			);
		}
		return {
			help: false,
			command: "migrate",
			target,
			leaveWaiting,
			before: values.before,
			to: values.to === undefined ? undefined : Number(values.to),
			apply: values.apply === true,
			by: values.by,
			database: values.database,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
		};
	},
	run: runMigrate,
} satisfies CommandRecord<MigrateParsed>;
