import { TEXT_OR_JSON, type TextOrJson } from "../inputs.js";
import { personIn } from "../resume.js";
import { runReprice } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneOf, UsageError } from "./parse.js";

export type RepriceParsed = {
	help: false;
	command: "reprice";
	flowId: string | undefined;
	since: string | undefined;
	until: string | undefined;
	model: string | undefined;
	adapter: string | undefined;
	seq: number | undefined;
	credits: number | undefined;
	apply: boolean;
	reason: string | undefined;
	by: string | undefined;
	database: string | undefined;
	format: TextOrJson;
};

const ZONED =
	/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

const instant = (name: string, value: string | undefined) => {
	if (value === undefined) return undefined;
	const at = new Date(value);
	if (!ZONED.test(value) || Number.isNaN(at.getTime())) {
		throw new UsageError(
			`reprice's --${name} must be a day, such as 2026-12-01, or an ISO 8601 time with its zone, such as 2026-12-01T09:00:00Z`,
		);
	}
	return at.toISOString();
};

const USAGE =
	"psytogen reprice [<flow id>] [--since <time>] [--until <time>] [--model <id>] [--adapter <port>.<name>] [--seq <n> [--credits <n>]] [--apply --reason <text> [--by user:<id>]] [--database <url>] [--format text|json]";

export const repriceCommand = {
	name: "reprice",
	summary:
		"price recorded model calls again by today's rates; correct a wrong cost",
	options: [
		"since",
		"until",
		"model",
		"adapter",
		"seq",
		"credits",
		"apply",
		"reason",
		"by",
		"database",
		"format",
	],
	parse(values, args): RepriceParsed {
		const [flowId, ...more] = args;
		if (more.length > 0)
			throw new UsageError(`unexpected argument "${more[0]}": ${USAGE}`);
		const apply = values.apply === true;
		if (
			apply !== (values.reason !== undefined && values.reason.trim() !== "")
		) {
			throw new UsageError(
				`reprice takes --apply and --reason together, the reason recorded with each correction: ${USAGE}`,
			);
		}
		if (
			values.by !== undefined &&
			(!apply || personIn(values.by) === undefined)
		) {
			throw new UsageError(
				`reprice takes --by with --apply, a person's party id, user:<id>: ${USAGE}`,
			);
		}
		if (
			(values.credits !== undefined && values.seq === undefined) ||
			(values.seq !== undefined && flowId === undefined)
		) {
			throw new UsageError(
				`reprice takes --credits with --seq, and --seq with the flow id whose fact it is: ${USAGE}`,
			);
		}
		const beside = (["since", "until", "model", "adapter"] as const).find(
			(name) => values[name] !== undefined,
		);
		if (values.seq !== undefined && beside !== undefined) {
			throw new UsageError(
				`reprice's --seq names one call, so --${beside} chooses nothing beside it: ${USAGE}`,
			);
		}
		if (values.seq !== undefined && !/^[1-9]\d{0,8}$/.test(values.seq)) {
			throw new UsageError(
				`reprice's --seq must be the seq of a fact, a whole number of 1 or more: ${USAGE}`,
			);
		}
		if (values.credits !== undefined && !/^\d+(\.\d+)?$/.test(values.credits)) {
			throw new UsageError(
				`reprice's --credits must be a number of 0 or more: ${USAGE}`,
			);
		}
		return {
			help: false,
			command: "reprice",
			flowId,
			since: instant("since", values.since),
			until: instant("until", values.until),
			model: values.model,
			adapter: values.adapter,
			seq: values.seq === undefined ? undefined : Number(values.seq),
			credits:
				values.credits === undefined ? undefined : Number(values.credits),
			apply,
			reason: values.reason,
			by: values.by,
			database: values.database,
			format: oneOf("format", values.format ?? "text", TEXT_OR_JSON),
		};
	},
	run: runReprice,
} satisfies CommandRecord<RepriceParsed>;
