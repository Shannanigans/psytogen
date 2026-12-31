import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { type Formatting, formsList } from "@psytogen/generator";
import {
	READERS,
	type ReaderName,
	SERVICE_DECLARATION,
	WEBHOOK_SCHEMES,
} from "@psytogen/mapper";
import { TEXT_OR_JSON } from "../inputs.js";
import { messageOf } from "../text.js";

export class UsageError extends Error {}

export function oneOf<T extends string>(
	option: string,
	value: string,
	allowed: readonly T[],
): T {
	if (!(allowed as readonly string[]).includes(value)) {
		throw new UsageError(
			`--${option} must be one of ${allowed.join(", ")}, got "${value}"`,
		);
	}
	return value as T;
}

const OPTIONS = {
	service: { type: "string" },
	include: { type: "string", multiple: true },
	external: { type: "string", multiple: true },
	reader: { type: "string" },
	format: { type: "string" },
	out: { type: "string" },
	around: { type: "string" },
	database: { type: "string" },
	port: { type: "string" },
	against: { type: "string" },
	reason: { type: "string" },
	since: { type: "string" },
	until: { type: "string" },
	adapter: { type: "string" },
	seq: { type: "string" },
	credits: { type: "string" },
	by: { type: "string" },
	dir: { type: "string" },
	psytogen: { type: "string" },
	"no-auth": { type: "boolean" },
	"no-server": { type: "boolean" },
	client: { type: "string" },
	base: { type: "string" },
	harness: { type: "string" },
	target: { type: "string" },
	binding: { type: "string" },
	kind: { type: "string" },
	method: { type: "string" },
	path: { type: "string" },
	access: { type: "string" },
	offers: { type: "string" },
	flow: { type: "string" },
	stream: { type: "boolean" },
	"start-only": { type: "boolean" },
	on: { type: "string", multiple: true },
	model: { type: "string" },
	dims: { type: "string" },
	read: { type: "string" },
	write: { type: "string" },
	from: { type: "string" },
	kept: { type: "string", multiple: true },
	tables: { type: "string" },
	reaches: { type: "string" },
	delivers: { type: "boolean" },
	receives: { type: "string" },
	mcp: { type: "string", multiple: true },
	reads: { type: "string", multiple: true },
	tools: { type: "string", multiple: true },
	streams: { type: "string", multiple: true },
	render: { type: "string", multiple: true },
	policy: { type: "string", multiple: true },
	change: { type: "string" },
	accept: { type: "boolean" },
	"accept-run": { type: "string" },
	before: { type: "string" },
	to: { type: "string" },
	apply: { type: "boolean" },
	every: { type: "boolean" },
	"leave-waiting": { type: "string", multiple: true },
	"safe-change": { type: "string", multiple: true },
	"stay-paused": { type: "string" },
	"why-failed": { type: "boolean" },
	"mark-undone": { type: "boolean" },
	keep: { type: "boolean" },
	help: { type: "boolean", short: "h" },
	all: { type: "boolean" },
	version: { type: "boolean" },
} as const;

export const GLOBAL_OPTIONS = ["help", "all", "version"] as const;

export type OptionName = Exclude<
	keyof typeof OPTIONS,
	(typeof GLOBAL_OPTIONS)[number]
>;

export const OPTION_NAMES = Object.keys(OPTIONS) as (keyof typeof OPTIONS)[];

export function optionsOf(argv: string[]) {
	return parseArgs({
		args: argv,
		allowPositionals: true,
		strict: true,
		tokens: true,
		options: OPTIONS,
	});
}

export type Values = ReturnType<typeof optionsOf>["values"];

export function typedOptions(
	tokens: ReturnType<typeof optionsOf>["tokens"],
): string[] {
	const names: string[] = [];
	for (const token of tokens) {
		if (token.kind === "option" && !names.includes(token.name)) {
			names.push(token.name);
		}
	}
	return names;
}

const MAP_FORMATS = ["json", "text", "html"] as const;
const DIFF_FORMATS = ["json", "text", "html"] as const;

export function inWords(names: readonly string[]): string {
	if (names.length < 2) return names.join("");
	return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

type Taker = { name: string; options: readonly string[] };

export function typedName(name: string): string {
	return name.split(".").join(" ");
}

const MACHINE_PATHS: readonly string[] = ["dir", "psytogen"];

export function recipeLine(
	record: Taker,
	values: Values,
	words: readonly string[],
	root: unknown,
): string[] {
	const own = words.at(-1) === root ? words.slice(0, -1) : words;
	const given = record.options
		.filter((option) => !MACHINE_PATHS.includes(option))
		.flatMap((option) => {
			const value = values[option as keyof Values];
			if (value === undefined || value === false) return [];
			if (value === true) return [`--${option}`];
			return (Array.isArray(value) ? value : [value]).flatMap((one) => [
				`--${option}`,
				one,
			]);
		});
	return [...typedName(record.name).split(" "), ...own, ...given];
}

export function refuseForeign(
	typed: readonly string[],
	command: string,
	own: readonly string[],
	records: readonly Taker[],
): void {
	const foreign = typed.find((option) => !own.includes(option));
	if (foreign === undefined) return;
	const takers = records
		.filter((record) => record.options.includes(foreign))
		.map((record) => typedName(record.name));
	throw new UsageError(
		`--${foreign} does not apply to ${command}; it applies to ${inWords(takers)}`,
	);
}

const GONE: ReadonlyMap<string, string> = new Map([
	["link-base", "a page map or diff writes links to no file"],
	["live", "psytogen view is the one live page"],
	["live-limit", "psytogen view is the one live page"],
]);

export function optionGone(error: unknown): string | undefined {
	if ((error as { code?: unknown }).code !== "ERR_PARSE_ARGS_UNKNOWN_OPTION")
		return undefined;
	const name = /^Unknown option '--([^'=]+)'/.exec(messageOf(error))?.[1];
	const instead = name === undefined ? undefined : GONE.get(name);
	return instead === undefined
		? undefined
		: `--${name} is no longer an option: ${instead}`;
}

export function formMissing(
	argv: string[],
	error: unknown,
): string | undefined {
	if (
		(error as { code?: unknown }).code !== "ERR_PARSE_ARGS_INVALID_OPTION_VALUE"
	) {
		return undefined;
	}
	const message = messageOf(error);
	if (message.startsWith("Option '--client")) {
		return "--client needs a client name";
	}
	if (message.startsWith("Option '--database")) {
		return "--database needs a URL; leave it off to use DATABASE_URL in the shell or in the project root's .env";
	}
	if (message.startsWith("Option '--receives")) {
		return `--receives needs a scheme, one of ${WEBHOOK_SCHEMES.join(", ")}`;
	}
	if (
		message.startsWith("Option '--kind") &&
		argv[0] === "add" &&
		argv[1] === "client"
	) {
		return `add client needs --kind <form>; the forms are ${formsList()}`;
	}
	return undefined;
}

export function oneFlowId(
	command: "trace" | "history" | "end" | "resume" | "migrate",
	given: readonly string[],
	usage: string,
): string {
	if (given.length === 0) return `${command} needs a flow id: ${usage}`;
	const each = given.map((arg) => `"${arg}"`).join(", ");
	return `${command} takes one flow id, got ${given.length} (${each}); quote an id that holds a space: ${usage}`;
}

export function formatterOf(root: string): string | undefined {
	const biome = join(root, "node_modules", ".bin", "biome");
	return existsSync(biome) ? biome : undefined;
}

export function formattingAt(root: string): Formatting {
	if (formatterOf(root) !== undefined) return { formatted: true };
	if (!existsSync(join(root, SERVICE_DECLARATION))) return { formatted: false };
	for (let at = dirname(root); ; at = dirname(at)) {
		if (formatterOf(at) !== undefined) return { formatted: true };
		if (dirname(at) === at) return { formatted: false };
	}
}

export type MappingParsed = {
	help: false;
	command: "check" | "map" | "diff";
	root: string;
	refA: string;
	refB: string;
	format: string;
	out: string | undefined;
	around?: string;
	options: {
		service: string | undefined;
		include: string[] | undefined;
		external: string[] | undefined;
		reader: ReaderName | undefined;
	};
};

export function mappingOf(
	command: MappingParsed["command"],
	values: Values,
	args: readonly string[],
	usage = "",
): MappingParsed {
	let refA = "";
	let refB = "";
	let root: string | undefined;
	let rest: string[];
	if (command === "diff") {
		const [a, b, r, ...more] = args;
		if (a === undefined || b === undefined) {
			throw new UsageError(`diff needs two refs: ${usage}`);
		}
		[refA, refB, root, rest] = [a, b, r, more];
	} else {
		[root, ...rest] = args;
	}
	if (rest.length > 0) {
		throw new UsageError(`unexpected argument "${rest[0]}"`);
	}
	let format: string;
	if (command === "check") {
		format = oneOf("format", values.format ?? "text", TEXT_OR_JSON);
	} else if (command === "map") {
		format = oneOf("format", values.format ?? "json", MAP_FORMATS);
		if (values.around !== undefined && format === "html") {
			throw new UsageError("--around writes json or text, not html");
		}
	} else {
		format = oneOf("format", values.format ?? "json", DIFF_FORMATS);
	}
	return {
		help: false,
		command,
		root: root ?? ".",
		refA,
		refB,
		format,
		out: values.out,
		...(values.around === undefined ? {} : { around: values.around }),
		options: {
			service: values.service,
			include: values.include,
			external: values.external,
			reader:
				values.reader === undefined
					? undefined
					: oneOf("reader", values.reader, READERS),
		},
	};
}

export type AddArguments = {
	help: false;
	command: "add";
	root: string;
};
