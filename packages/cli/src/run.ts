import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { noJournal, runService } from "@psytogen/flow";
import { servicePathOf } from "@psytogen/generator";
import {
	canonicalJson,
	holdsTarballs,
	type Manifest,
	SERVICE_DECLARATION,
	VENDOR,
} from "@psytogen/mapper";
import { THEME_PROPERTIES } from "@psytogen/observatory/model";
import { clean } from "./ansi.js";
import { BOARD_FILE } from "./board.js";
import type { AddWaysOfWorkingParsed } from "./commands/add/ways-of-working.js";
import type { BackfillParsed } from "./commands/backfill.js";
import type { BoardParsed } from "./commands/board.js";
import type { DriftParsed } from "./commands/drift.js";
import type { EndParsed } from "./commands/end.js";
import type { EvalParsed } from "./commands/eval.js";
import type { HistoryParsed } from "./commands/history.js";
import {
	ADD_USAGE,
	type AddParsed,
	COMMANDS,
	type CommandEntry,
} from "./commands/index.js";
import type { MigrateParsed } from "./commands/migrate.js";
import type { NewParsed } from "./commands/new.js";
import {
	formMissing,
	type MappingParsed,
	optionGone,
	optionsOf,
	recipeLine,
	refuseForeign,
	typedName,
	typedOptions,
	UsageError,
	type Values,
} from "./commands/parse.js";
import type { PlanParsed } from "./commands/plan.js";
import type { RefoldParsed } from "./commands/refold.js";
import type { RepriceParsed } from "./commands/reprice.js";
import type { ResumeParsed } from "./commands/resume.js";
import type { TraceParsed } from "./commands/trace.js";
import type { VersionsParsed } from "./commands/versions.js";
import type { ViewParsed } from "./commands/view.js";
import { endAnswer } from "./end.js";
import { evalAnswer } from "./eval.js";
import type { Terminal, TextOrJson } from "./inputs.js";
import { mixedInstallHere } from "./install.js";
import { journalUrl, projectDatabase } from "./journal-location.js";
import {
	type FlowMigrated,
	migrateCode,
	migrateText,
	nothingOf,
	type Registrations,
	registrationsOf,
} from "./migrate.js";
import {
	findService,
	type ResolvedRoot,
	rebased,
	resolveRoot,
	runPipeline,
} from "./pipeline.js";
import { planText, planVerdict, whyFailedText } from "./plan.js";
import { referenceText, topicNames } from "./reference.js";
import { refoldData, refoldText } from "./refold.js";
import { adaptersIn, repriceText } from "./reprice.js";
import {
	agentTypeNamed,
	agentTypeResumeAnswer,
	resumeAnswer,
	rulesOf,
	standingIn,
} from "./resume.js";
import { AS_NOBODY, refusalText, served } from "./served.js";
import { add } from "./services/add.js";
import { backfill } from "./services/backfill.js";
import { board } from "./services/board.js";
import { check } from "./services/check.js";
import { diff } from "./services/diff.js";
import { drift } from "./services/drift.js";
import { history } from "./services/history.js";
import { map } from "./services/map.js";
import { migrate } from "./services/migrate.js";
import { project } from "./services/new.js";
import { plan } from "./services/plan.js";
import { refold } from "./services/refold.js";
import { reprice } from "./services/reprice.js";
import { trace } from "./services/trace.js";
import { versions } from "./services/versions.js";
import { SIGNALS } from "./signals.js";
import { firstLine, messageOf, redact } from "./text.js";
import {
	OBSERVATORY_PAGE,
	OBSERVATORY_THEMES,
	startView,
} from "./view-reads.js";
import { VIEW_HOST, VIEW_PORT, type ViewServer } from "./view-server.js";

export type Io = {
	stdout: { write(text: string): unknown; isTTY?: boolean };
	stderr: { write(text: string): unknown; isTTY?: boolean };
	cwd: string;
	env?: Readonly<Record<string, string | undefined>>;
	ask?: (question: string) => Promise<string | undefined>;
	open?: (url: string) => void;
};

const DESCRIPTION_COLUMN = 35;

function commandFile(name: string): string {
	return `commands/${name.split(".").join("-")}.md`;
}

function isTopic(name: string): boolean {
	return topicNames().includes(name);
}

function textBlock(path: string): string[] {
	const lines = referenceText(path).split("\n");
	const fence = lines.indexOf("```text");
	if (fence === -1) return [];
	return lines.slice(fence + 1, lines.indexOf("```", fence + 1));
}

function synopsisOf(name: string): string[] {
	const synopsis: string[] = [];
	for (const line of textBlock(commandFile(name))) {
		if (line.trim() === "" || line.startsWith(" ".repeat(DESCRIPTION_COLUMN))) {
			break;
		}
		const described =
			line.length > DESCRIPTION_COLUMN &&
			line[DESCRIPTION_COLUMN - 1] === " " &&
			!/^[<[-]/.test(line.slice(DESCRIPTION_COLUMN));
		synopsis.push(
			described ? line.slice(0, DESCRIPTION_COLUMN).trimEnd() : line,
		);
	}
	return synopsis;
}

function entryLines(entry: CommandEntry): string[] {
	return [...synopsisOf(entry.name), `      ${entry.summary}`];
}

function listLines(names: readonly string[], indent = 2): string[] {
	const lines: string[] = [];
	const at = " ".repeat(indent);
	let line = "";
	names.forEach((name, i) => {
		const word = i < names.length - 1 ? `${name},` : name;
		const longer = line === "" ? `${at}${word}` : `${line} ${word}`;
		if (line !== "" && longer.length > 80) {
			lines.push(line);
			line = `${at}${word}`;
		} else {
			line = longer;
		}
	});
	if (line !== "") lines.push(line);
	return lines;
}

const isAdd = (entry: CommandEntry): boolean => entry.name.startsWith("add.");

function addEntryLines(): string[] {
	return [
		"  psytogen add <kind> [options] [root]",
		"      add to a project; psytogen add --help prints each kind's usage, of:",
		...listLines(
			COMMANDS.filter(isAdd).map((entry) => entry.name.slice("add.".length)),
			6,
		),
	];
}

function shortHelp(): string {
	const first = COMMANDS.findIndex(isAdd);
	return `${[
		...textBlock("README.md"),
		...COMMANDS.slice(0, first).flatMap(entryLines),
		...addEntryLines(),
		...COMMANDS.slice(first)
			.filter((entry) => !isAdd(entry))
			.flatMap(entryLines),
		"",
		"Topics:",
		...listLines(topicNames()),
		"",
		"  psytogen <command|topic> --help  print a command's usage or a topic",
		"  psytogen <command> --help --all  print a command's whole reference",
		"  psytogen --version               print the version; in a checkout, its commit",
	].join("\n")}\n`;
}

function addHelp(): string {
	return `${[
		...COMMANDS.filter(isAdd).flatMap(entryLines),
		"",
		"  psytogen add <kind> --help        print an add command's usage",
		"  psytogen add <kind> --help --all  print an add command's whole reference",
	].join("\n")}\n`;
}

function usageOf(entry: CommandEntry): string {
	return `${[
		...textBlock(commandFile(entry.name)),
		"",
		`psytogen ${typedName(entry.name)} --help --all prints the whole reference.`,
	].join("\n")}\n`;
}

function helpOf(words: readonly string[], all: boolean): string {
	const [first, second] = words;
	if (first === undefined) return shortHelp();
	if (!isCommand(first)) return referenceText(`topics/${first}.md`);
	const named = first === "add" ? `add.${second}` : first;
	const entry = COMMANDS.find((c) => c.name === named);
	if (entry === undefined) return addHelp();
	if (!all) return usageOf(entry);
	return [
		commandFile(entry.name),
		...(entry.with ?? []).map((topic) => `topics/${topic}.md`),
	]
		.map(referenceText)
		.join("\n");
}

function terminalStderr(io: Io): Io {
	const { stderr } = io;
	if (stderr.isTTY !== true) return io;
	return {
		...io,
		stderr: {
			isTTY: true,
			write: (text: string) =>
				stderr.write(
					text
						.split("\n")
						.map((line) => clean(line))
						.join("\n"),
				),
		},
	};
}

const PACKAGE_DIR = fileURLToPath(new URL("../", import.meta.url));

function packageVersion(): string {
	const json = JSON.parse(
		readFileSync(new URL("../package.json", import.meta.url), "utf8"),
	) as { version?: unknown };
	return String(json.version);
}

export function checkoutCommit(dir: string): string | undefined {
	const git = (args: readonly string[]) =>
		spawnSync("git", args, {
			cwd: dir,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			shell: false,
		});
	const tracked = git(["ls-files", "--error-unmatch", "package.json"]);
	if (tracked.status !== 0) return undefined;
	const head = git(["rev-parse", "--short", "HEAD"]);
	const commit = head.status === 0 ? head.stdout.trim() : "";
	return /^[0-9a-f]{7,}$/.test(commit) ? commit : undefined;
}

export function versionLine(
	version: string,
	commit: string | undefined,
): string {
	return commit === undefined
		? `psytogen ${version}`
		: `psytogen ${version} (checkout ${commit})`;
}

export async function run(argv: string[], given: Io): Promise<number> {
	const io = terminalStderr(given);
	let parsed: ReturnType<typeof parse>;
	try {
		parsed = parse(argv, io.cwd);
	} catch (error) {
		io.stderr.write(`psytogen: ${firstLine(messageOf(error))}\n`);
		return 2;
	}
	if (parsed.help) {
		let help: string;
		try {
			help = helpOf(parsed.words, parsed.all);
		} catch (error) {
			io.stderr.write(`psytogen: ${firstLine(messageOf(error))}\n`);
			return 2;
		}
		io.stdout.write(help);
		return 0;
	}
	const mixed = mixedInstallHere();
	if (mixed !== undefined) {
		io.stderr.write(`psytogen: ${mixed}\n`);
		return 2;
	}
	if ("version" in parsed) {
		const commit = checkoutCommit(PACKAGE_DIR);
		io.stdout.write(`${versionLine(packageVersion(), commit)}\n`);
		return 0;
	}
	return parsed.entry.run(parsed.given, io, parsed.line);
}

const echoed = (line: string, given: string, ...paths: string[]): string =>
	paths.reduce((text, path) => text.split(path).join(given), line);

async function mappingRoot(
	parsed: MappingParsed,
	io: Io,
): Promise<
	{ absolute: string; root: string; service: string | undefined } | undefined
> {
	const absolute = resolve(io.cwd, parsed.root);
	const given = parsed.options.service;
	if (given !== undefined) return { absolute, root: absolute, service: given };
	try {
		const resolved = await resolveRoot(absolute, io.cwd);
		return { absolute, root: resolved.root, service: resolved.service };
	} catch (error) {
		io.stderr.write(
			`psytogen: ${echoed(firstLine(messageOf(error)), parsed.root, absolute)}\n`,
		);
		return undefined;
	}
}

export async function runCheck(parsed: MappingParsed, io: Io): Promise<number> {
	const at = await mappingRoot(parsed, io);
	if (at === undefined) return 2;
	const { format, out } = parsed;
	const answered = await served(
		"check",
		runService(
			check,
			{
				root: at.root,
				options: { ...parsed.options, service: at.service },
				format,
				...(out === undefined ? {} : { out: resolve(io.cwd, out) }),
				terminal: terminalFor(io, format, out),
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => echoed(line, parsed.root, at.absolute, at.root),
	);
	if (answered === undefined) return 2;
	const { text, code } = answered.answer;
	if (out === undefined) io.stdout.write(formatted(io, format, text));
	return code;
}

export async function runMap(parsed: MappingParsed, io: Io): Promise<number> {
	const at = await mappingRoot(parsed, io);
	if (at === undefined) return 2;
	const { format, out } = parsed;
	const answered = await served(
		"map",
		runService(
			map,
			{
				root: at.root,
				options: { ...parsed.options, service: at.service },
				format,
				...(out === undefined ? {} : { out: resolve(io.cwd, out) }),
				...(parsed.around === undefined ? {} : { around: parsed.around }),
				terminal: terminalFor(io, format, out),
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => echoed(line, parsed.root, at.absolute, at.root),
	);
	if (answered === undefined) return 2;
	const { text } = answered.answer;
	if (out === undefined) io.stdout.write(formatted(io, format, text));
	return 0;
}

export async function runDiff(parsed: MappingParsed, io: Io): Promise<number> {
	const { root, format, out } = parsed;
	const absolute = resolve(io.cwd, root);
	const answered = await served(
		"diff",
		runService(
			diff,
			{
				root: absolute,
				refA: parsed.refA,
				refB: parsed.refB,
				options: parsed.options,
				format,
				...(out === undefined ? {} : { out: resolve(io.cwd, out) }),
				terminal: terminalFor(io, format, out),
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => echoed(line, root, absolute),
	);
	if (answered === undefined) return 2;
	if (out === undefined) {
		io.stdout.write(formatted(io, format, answered.answer.text));
	}
	return 0;
}

export async function runView(parsed: ViewParsed, io: Io): Promise<number> {
	const print = printer(io);
	let started: ViewServer;
	try {
		const { root, service } = await resolveRoot(
			resolve(io.cwd, parsed.root),
			io.cwd,
		);
		started = await startView({
			root,
			options: { ...parsed.options, service },
			...(parsed.against === undefined ? {} : { against: parsed.against }),
			page: OBSERVATORY_PAGE,
			home: homedir(),
			psytogen: OBSERVATORY_THEMES,
			properties: THEME_PROPERTIES,
			port: parsed.port ?? VIEW_PORT,
			database: parsed.database,
			shell: io.env?.DATABASE_URL,
			by: parsed.by,
			said: (line) => print(`${line}\n`),
			env: io.env ?? {},
			wrote: print,
		});
	} catch (error) {
		const taken =
			error instanceof Error && "code" in error && error.code === "EADDRINUSE";
		io.stderr.write(
			taken
				? `psytogen: view: port ${parsed.port ?? VIEW_PORT} on ${VIEW_HOST} is taken; name another with --port\n`
				: `psytogen: view: ${firstLine(messageOf(error))}\n`,
		);
		return 2;
	}
	const server = started;
	io.stdout.write(
		`the observatory, on this machine alone: ${server.url}\nCtrl-C stops it\n`,
	);
	if (io.stdout.isTTY === true) io.open?.(server.opener());
	const code = await new Promise<number>((done) => {
		const stops = SIGNALS.map(([signal, n]) => {
			const stop = () => {
				for (const [s, listener] of stops) process.off(s, listener);
				done(signal === "SIGINT" ? 0 : 128 + n);
			};
			return [signal, stop] as const;
		});
		for (const [s, listener] of stops) process.on(s, listener);
	});
	await server.close();
	return code;
}

async function databaseOf(
	command:
		| "trace"
		| "history"
		| "end"
		| "resume"
		| "migrate"
		| "backfill"
		| "refold"
		| "reprice",
	flag: string | undefined,
	io: Io,
): Promise<string | undefined> {
	let url: string | undefined;
	try {
		url = await journalUrl({
			flag,
			shell: io.env?.DATABASE_URL,
			file: async () =>
				projectDatabase((await resolveRoot(io.cwd, io.cwd)).root),
		});
	} catch (error) {
		io.stderr.write(`psytogen: ${command}: ${firstLine(messageOf(error))}\n`);
		return undefined;
	}
	if (url === undefined) {
		io.stderr.write(
			`psytogen: ${command} needs a database: --database <url>, DATABASE_URL in the shell, or DATABASE_URL in the project root's .env\n`,
		);
	}
	return url;
}

export async function runTrace(parsed: TraceParsed, io: Io): Promise<number> {
	const url = await databaseOf("trace", parsed.database, io);
	if (url === undefined) return 2;
	const out =
		parsed.out === undefined ? undefined : resolve(io.cwd, parsed.out);
	const answered = await served(
		"trace",
		runService(
			trace,
			{ flowId: parsed.flowId, format: parsed.format, database: url, out },
			AS_NOBODY,
			noJournal,
		),
		io,
	);
	if (answered === undefined) return 2;
	const { text, segment } = answered.answer;
	if (out === undefined) {
		io.stdout.write(toTerminal(io) ? terminalJson(text) : text);
	}
	if (segment !== undefined) io.stderr.write(refusalText("trace", segment));
	return 0;
}

export async function runHistory(
	parsed: HistoryParsed,
	io: Io,
): Promise<number> {
	const url = await databaseOf("history", parsed.database, io);
	if (url === undefined) return 2;
	const out =
		parsed.out === undefined ? undefined : resolve(io.cwd, parsed.out);
	const answered = await served(
		"history",
		runService(
			history,
			{
				flowId: parsed.flowId,
				database: url,
				out,
				from: parsed.from,
				by: parsed.by,
			},
			AS_NOBODY,
			noJournal,
		),
		io,
	);
	if (answered === undefined) return 2;
	const { text, segment } = answered.answer;
	if (out === undefined) {
		io.stdout.write(toTerminal(io) ? terminalJson(text) : text);
	}
	if (segment !== undefined) io.stderr.write(refusalText("history", segment));
	return 0;
}

export async function runVersions(
	parsed: VersionsParsed,
	io: Io,
): Promise<number> {
	const absolute = resolve(io.cwd, parsed.root);
	let resolved: ResolvedRoot;
	try {
		resolved = await resolveRoot(absolute, io.cwd);
	} catch (error) {
		io.stderr.write(
			`psytogen: ${echoed(firstLine(messageOf(error)), parsed.root, absolute)}\n`,
		);
		return 2;
	}
	const shell = io.env?.DATABASE_URL;
	const answered = await served(
		"versions",
		runService(
			versions,
			{
				root: resolved.root,
				...(resolved.service === undefined
					? {}
					: { service: resolved.service }),
				...(parsed.database === undefined ? {} : { database: parsed.database }),
				...(shell === undefined ? {} : { shell }),
				format: parsed.format,
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => echoed(line, parsed.root, absolute, resolved.root),
	);
	if (answered === undefined) return 2;
	const { text, unreadable } = answered.answer;
	io.stdout.write(shownAs(io, parsed.format, text));
	return unreadable ? 1 : 0;
}

export async function runEnd(parsed: EndParsed, io: Io): Promise<number> {
	const url = await databaseOf("end", parsed.database, io);
	if (url === undefined) return 2;
	const answer = await endAnswer(
		parsed.flowId,
		{ by: parsed.by, reason: parsed.reason },
		url,
	);
	if (answer.code === 2) {
		io.stderr.write(answer.stderr);
		return 2;
	}
	io.stdout.write(toTerminal(io) ? terminalText(answer.stdout) : answer.stdout);
	return 0;
}

export async function runResume(parsed: ResumeParsed, io: Io): Promise<number> {
	const url = await databaseOf("resume", parsed.database, io);
	if (url === undefined) return 2;
	let manifest: Manifest;
	try {
		const { root, service } = await resolveRoot(io.cwd, io.cwd);
		manifest = (await runPipeline(root, { service })).manifest;
	} catch (error) {
		io.stderr.write(`psytogen: resume: ${firstLine(messageOf(error))}\n`);
		return 2;
	}
	const rules = rulesOf(manifest);
	const answer = agentTypeNamed(manifest, parsed.target)
		? await agentTypeResumeAnswer(
				parsed.target,
				{ by: parsed.by },
				url,
				rules.retries,
			)
		: await resumeAnswer(parsed.target, { by: parsed.by }, url, rules);
	if ("stderr" in answer) io.stderr.write(answer.stderr);
	if ("run" in answer && answer.run !== undefined)
		written(io, parsed.format, answer.run, answer.stdout);
	return answer.code;
}

export async function runMigrate(
	{
		target,
		leaveWaiting,
		before,
		to,
		apply,
		by,
		database,
		format,
	}: MigrateParsed,
	io: Io,
): Promise<number> {
	const url = await databaseOf("migrate", database, io);
	if (url === undefined) return 2;
	let project: {
		root: string;
		registrations: Registrations;
		standing: readonly string[];
	};
	try {
		const { root, service } = await resolveRoot(io.cwd, io.cwd);
		const { manifest } = await runPipeline(root, { service });
		project = {
			root,
			registrations: registrationsOf(manifest),
			standing: standingIn(manifest),
		};
	} catch (error) {
		io.stderr.write(`psytogen: migrate: ${firstLine(messageOf(error))}\n`);
		return 2;
	}
	const every = target === undefined;
	const targets = every ? Object.keys(project.registrations).sort() : [target];
	let worst = 0;
	const left: string[] = [];
	const flows: FlowMigrated[] = [];
	const data = () => {
		if (format === "json") written(io, format, { applied: apply, flows }, "");
	};
	for (const each of targets) {
		const answered = await served(
			"migrate",
			runService(
				migrate,
				{ target: each, before, to, apply, by, ...project, database: url },
				AS_NOBODY,
				noJournal,
			),
			io,
			(line) => redact(line, url),
		);
		if (answered === undefined) {
			if (flows.length > 0) data();
			return 2;
		}
		const { answer } = answered;
		if (every && nothingOf(answer)) continue;
		const { of: _, ...flow } = answer;
		flows.push(flow);
		const { stdout, stderr } = migrateText(answer, apply);
		io.stderr.write(stderr);
		if (format === "text") written(io, format, flow, stdout);
		const code = migrateCode(answer);
		if (!leaveWaiting.includes(each)) worst = Math.max(worst, code);
		else if (code !== 0) left.push(each);
	}
	data();
	if (every && worst === 0 && format === "text")
		io.stdout.write(
			`every flow's open instances: read, none refused${left.length === 0 ? "" : ` but those left waiting: ${left.join(", ")}`}\n`,
		);
	return worst;
}

export async function runBackfill(
	{ database }: BackfillParsed,
	io: Io,
): Promise<number> {
	const url = await databaseOf("backfill", database, io);
	if (url === undefined) return 2;
	let root: string;
	try {
		root = (await resolveRoot(io.cwd, io.cwd)).root;
	} catch (error) {
		io.stderr.write(`psytogen: backfill: ${firstLine(messageOf(error))}\n`);
		return 2;
	}
	const answered = await served(
		"backfill",
		runService(backfill, { root, database: url }, AS_NOBODY, noJournal),
		io,
		(line) => redact(line, url),
	);
	if (answered === undefined) return 2;
	const kinds = answered.answer;
	const read = kinds.reduce((sum, each) => sum + each.read, 0);
	const text = [
		...kinds.map((each) => `${each.kind} · facts read: ${each.read}`),
		`marked kinds: ${kinds.length} · facts read: ${read}`,
	].join("\n");
	io.stdout.write(`${toTerminal(io) ? terminalText(text) : text}\n`);
	return 0;
}

export async function runRefold(
	{ database, apply, format }: RefoldParsed,
	io: Io,
): Promise<number> {
	const url = await databaseOf("refold", database, io);
	if (url === undefined) return 2;
	const answered = await served(
		"refold",
		runService(refold, { database: url, apply }, AS_NOBODY, noJournal),
		io,
		(line) => redact(line, url),
	);
	if (answered === undefined) return 2;
	const { text, code } = refoldText(answered.answer, apply);
	written(io, format, refoldData(answered.answer, apply), `${text}\n`);
	return code;
}

export async function runReprice(
	{ database, format, ...asked }: RepriceParsed,
	io: Io,
): Promise<number> {
	const url = await databaseOf("reprice", database, io);
	if (url === undefined) return 2;
	let project: { root: string; adapters: Readonly<Record<string, string>> };
	try {
		const { root, service } = await resolveRoot(io.cwd, io.cwd);
		const { manifest } = await runPipeline(root, { service });
		project = { root, adapters: adaptersIn(manifest) };
	} catch (error) {
		io.stderr.write(`psytogen: reprice: ${firstLine(messageOf(error))}\n`);
		return 2;
	}
	const { help: _, command: __, ...query } = asked;
	const answered = await served(
		"reprice",
		runService(
			reprice,
			{ ...query, ...project, database: url },
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => redact(line, url),
	);
	if (answered === undefined) return 2;
	const { text, code } = repriceText(answered.answer, asked.apply);
	const data = { applied: asked.apply, ...answered.answer };
	written(io, format, data, `${text}\n`);
	return code;
}

export async function runPlan(
	{
		root: given,
		database,
		leaveWaiting,
		safeChanges,
		stayPaused,
		whyFailed,
		markUndone,
		format,
	}: PlanParsed,
	io: Io,
): Promise<number> {
	const absolute = resolve(io.cwd, given);
	let resolved: ResolvedRoot;
	try {
		resolved = await resolveRoot(absolute, io.cwd);
	} catch (error) {
		io.stderr.write(
			`psytogen: ${echoed(firstLine(messageOf(error)), given, absolute)}\n`,
		);
		return 2;
	}
	const { root, service } = resolved;
	const answered = await served(
		"plan",
		runService(
			plan,
			{
				root,
				service,
				database,
				shell: io.env?.DATABASE_URL,
				leaveWaiting,
				stayPaused,
				outlineFile: io.env?.PSYTOGEN_OUTLINE,
				whyFailed,
				markUndone,
				inDeploy: io.env?.PSYTOGEN_DEPLOY !== undefined,
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => echoed(line, given, absolute, root),
	);
	if (answered === undefined) return 2;
	const { answer } = answered;
	const { text, code } =
		answer.asked === "why"
			? whyFailedText(answer.failed)
			: planText(answer, leaveWaiting, stayPaused, safeChanges);
	const data =
		answer.asked === "why"
			? answer
			: { ...answer, ...planVerdict(answer, leaveWaiting, safeChanges) };
	written(io, format, data, `${text}\n`);
	return code;
}

export async function runDrift(parsed: DriftParsed, io: Io): Promise<number> {
	const given = resolve(io.cwd, parsed.root);
	let root = given;
	try {
		root = (rootAsText(given) ?? (await resolveRoot(given, io.cwd))).root;
	} catch (error) {
		io.stderr.write(
			`psytogen: ${echoed(firstLine(messageOf(error)), parsed.root, given)}\n`,
		);
		return 2;
	}
	const release =
		parsed.psytogen !== undefined
			? resolve(io.cwd, parsed.psytogen)
			: holdsTarballs(root)
				? join(root, VENDOR)
				: undefined;
	const echo = (line: string) =>
		echoed(
			parsed.psytogen === undefined || release === undefined
				? line
				: echoed(line, parsed.psytogen, release),
			parsed.root,
			given,
			root,
		);
	const answered = await served(
		"drift",
		runService(
			drift,
			{
				root,
				given: parsed.root,
				release,
				releaseGiven: release === undefined ? undefined : echo(release),
				keep: parsed.keep,
				format: parsed.format,
				terminal: terminalFor(io, parsed.format, undefined),
				...(io.env === undefined ? {} : { env: io.env }),
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		echo,
	);
	if (answered === undefined) return 2;
	io.stdout.write(
		parsed.format === "json" && toTerminal(io)
			? terminalJson(answered.answer)
			: answered.answer,
	);
	return 0;
}

export async function runBoard(parsed: BoardParsed, io: Io): Promise<number> {
	const answered = await served(
		"board",
		runService(
			board,
			{ root: resolve(io.cwd, parsed.root), given: parsed.root },
			AS_NOBODY,
			noJournal,
		),
		io,
	);
	if (answered === undefined) return 2;
	const { changed, rows } = answered.answer;
	io.stdout.write(
		`${posix.join(parsed.root, BOARD_FILE)}: ${changed ? "written" : "unchanged"}, rows: ${rows}\n`,
	);
	return 0;
}

export async function runEvalCommand(
	parsed: EvalParsed,
	io: Io,
): Promise<number> {
	const print = printer(io);
	const answer = await evalAnswer(parsed, {
		cwd: io.cwd,
		env: io.env ?? {},
		write: print,
		signals: process,
	});
	if (answer.stdout !== "") print(answer.stdout);
	if (answer.stderr !== "") io.stderr.write(answer.stderr);
	return answer.code;
}

export async function runNew(
	parsed: NewParsed,
	io: Io,
	line: readonly string[],
): Promise<number> {
	const target = resolve(io.cwd, parsed.dir);
	const answered = await served(
		"new",
		runService(
			project,
			{
				name: parsed.name,
				target,
				dir: parsed.dir,
				here: target === resolve(io.cwd),
				release:
					parsed.psytogen === undefined
						? undefined
						: resolve(io.cwd, parsed.psytogen),
				psytogen: parsed.psytogen,
				auth: parsed.auth,
				server: parsed.server,
				harness: parsed.harness,
				client: parsed.client,
				env: io.env,
				line,
			},
			AS_NOBODY,
			noJournal,
		),
		io,
		(line) => line.split(target).join(parsed.dir),
	);
	if (answered === undefined) return 2;
	io.stdout.write(
		toTerminal(io) ? terminalText(answered.answer) : answered.answer,
	);
	return 0;
}

export async function runAddWaysOfWorking(
	parsed: AddWaysOfWorkingParsed,
	io: Io,
	line: readonly string[],
): Promise<number> {
	const given = resolve(io.cwd, parsed.root);
	return added(parsed, io, line, given, undefined, (text) =>
		text.split(given).join(parsed.root),
	);
}

function rootAsText(given: string): ResolvedRoot | undefined {
	const file = join(given, SERVICE_DECLARATION);
	if (!existsSync(file)) return { root: resolve(given), service: undefined };
	const path = servicePathOf(readFileSync(file, "utf8"), file);
	return path === undefined ? undefined : rebased(resolve(given), path);
}

export async function runAdd(
	parsed: Exclude<AddParsed, AddWaysOfWorkingParsed>,
	io: Io,
	line: readonly string[],
): Promise<number> {
	const given = resolve(io.cwd, parsed.root);
	let target = given;
	const echo = (line: string) => {
		const asGiven = line.split(given).join(parsed.root);
		return target === given
			? asGiven
			: asGiven.split(target).join(relative(io.cwd, target) || ".");
	};
	let service: string;
	try {
		const resolved = rootAsText(given) ?? (await resolveRoot(given, io.cwd));
		target = resolved.root;
		service = resolved.service ?? findService(target);
	} catch (error) {
		io.stderr.write(`psytogen: ${echo(firstLine(messageOf(error)))}\n`);
		return 2;
	}
	return added(parsed, io, line, target, service, echo);
}

async function added(
	parsed: AddParsed,
	io: Io,
	line: readonly string[],
	root: string,
	service: string | undefined,
	echo: (line: string) => string,
): Promise<number> {
	const { help: _help, command: _command, root: _root, ...form } = parsed;
	const answered = await served(
		`add ${form.kind}`,
		runService(
			add,
			{ root, service, form, env: io.env, line },
			AS_NOBODY,
			noJournal,
		),
		io,
		echo,
	);
	if (answered === undefined) return 2;
	io.stdout.write(
		toTerminal(io) ? terminalText(answered.answer) : answered.answer,
	);
	return 0;
}

type Parsed =
	| { help: true; words: readonly string[]; all: boolean }
	| { help: false; version: true }
	| {
			help: false;
			entry: CommandEntry;
			given: unknown;
			line: readonly string[];
	  };

function parse(argv: string[], cwd: string): Parsed {
	try {
		return parseGiven(argv, cwd);
	} catch (error) {
		const missing = formMissing(argv, error) ?? optionGone(error);
		if (missing !== undefined) throw new UsageError(missing);
		throw error;
	}
}

function parseGiven(argv: string[], cwd: string): Parsed {
	const { values, positionals, tokens } = optionsOf(argv);
	const [command, ...args] = positionals;
	if (
		values.help === true &&
		(command === undefined || isCommand(command) || isTopic(command))
	) {
		return { help: true, words: positionals, all: values.all === true };
	}
	if (values.all === true && values.help !== true) {
		throw new UsageError(
			"--all goes with --help: psytogen <command> --help --all prints its whole reference",
		);
	}
	if (values.version === true) {
		if (command !== undefined) {
			throw new UsageError("--version takes no command");
		}
		return { help: false, version: true };
	}
	if (command === undefined) {
		throw new UsageError("no command; try psytogen --help");
	}
	if (!isCommand(command)) {
		throw new UsageError(`unknown command "${command}"; try psytogen --help`);
	}
	const [kind, ...words] = args;
	const entry = COMMANDS.find(
		(c) => c.name === (command === "add" ? `add.${kind}` : command),
	);
	refuseForeign(
		typedOptions(tokens),
		entry === undefined ? command : typedName(entry.name),
		entry?.options ?? [],
		COMMANDS,
	);
	if (command === "add") {
		if (kind === undefined) {
			throw new UsageError(`add needs a kind: ${ADD_USAGE}`);
		}
		if (entry === undefined) {
			throw new UsageError(`unknown kind "${kind}"; ${ADD_USAGE}`);
		}
		return parsedBy(entry, values, words, cwd);
	}
	if (entry === undefined) {
		throw new UsageError(`unknown command "${command}"; try psytogen --help`);
	}
	return parsedBy(entry, values, args, cwd);
}

function parsedBy(
	entry: CommandEntry,
	values: Values,
	words: readonly string[],
	cwd: string,
): Parsed {
	const parsed = entry.parse(values, words, cwd);
	const root = (parsed as { root?: unknown }).root;
	return {
		help: false,
		entry,
		given: parsed,
		line: recipeLine(entry, values, words, root),
	};
}

function isCommand(name: string): boolean {
	return COMMANDS.some((c) => c.name.split(".")[0] === name);
}

function terminalFor(
	io: Io,
	format: string,
	out: string | undefined,
): Terminal {
	return {
		tty: io.stdout.isTTY === true && out === undefined && format === "text",
		NO_COLOR: io.env?.NO_COLOR,
		COLORTERM: io.env?.COLORTERM,
		COLORFGBG: io.env?.COLORFGBG,
	};
}

const toTerminal = (io: Io, out?: string): boolean =>
	io.stdout.isTTY === true && out === undefined;

export const printer =
	(io: Io) =>
	(text: string): void => {
		io.stdout.write(toTerminal(io) ? terminalText(text) : text);
	};

const shownAs = (io: Io, format: TextOrJson, text: string): string =>
	!toTerminal(io)
		? text
		: format === "json"
			? terminalJson(text)
			: terminalText(text);

const written = (
	io: Io,
	format: TextOrJson,
	data: object,
	text: string,
): void => {
	io.stdout.write(
		shownAs(
			io,
			format,
			format === "json"
				? canonicalJson(JSON.parse(JSON.stringify(data)))
				: text,
		),
	);
};

export function terminalText(text: string): string {
	return text
		.split("\n")
		.map((line) => clean(line))
		.join("\n");
}

export function terminalPage(text: string): string {
	return text
		.split("\n")
		.map((line) =>
			line
				.split("\t")
				.map((part) => clean(part))
				.join("\t"),
		)
		.join("\n");
}

const formatted = (io: Io, format: string, text: string): string =>
	!toTerminal(io)
		? text
		: format === "json"
			? terminalJson(text)
			: format === "html"
				? terminalPage(text)
				: text;

export function terminalJson(text: string): string {
	let out = "";
	for (const ch of text) {
		const point = ch.codePointAt(0) ?? 0;
		out +=
			point >= 0x7f && clean(ch) !== ch
				? `\\u${point.toString(16).padStart(4, "0")}`
				: ch;
	}
	return out;
}
