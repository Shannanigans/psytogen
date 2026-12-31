import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import {
	CASE_NAME,
	cellAddress,
	committedResults,
	EVAL_ENV,
	EVAL_RUNS_DIR,
	evalRunResult,
	readEvalCases,
	readEvalResults,
	readEvalRun,
	writeResults,
} from "@psytogen/flow";
import {
	evalFile,
	evalResultFile,
	extract,
	sightEvals,
} from "@psytogen/mapper";
import { Cause, Effect, Exit } from "effect";
import type { EvalParsed } from "./commands/eval.js";
import { findService, resolveRoot } from "./pipeline.js";
import { SIGNALS, type Signal, type Signals } from "./signals.js";
import { firstLine, firstLineOf, messageOf } from "./text.js";

export type EvalTarget = {
	module: string;
	eval: string;
	case?: string;
	point?: string;
};

export function evalTarget(text: string): EvalTarget | undefined {
	const match =
		/^([A-Za-z][A-Za-z0-9]*)\.([^/:]+)(?:\/([^/:]*))?(?::([A-Za-z0-9][A-Za-z0-9_-]*))?$/.exec(
			text,
		);
	if (match === null) return undefined;
	const [, module, name, caseName, point] = match as unknown as [
		string,
		string,
		string,
		string | undefined,
		string | undefined,
	];
	if (name === "." || name === "..") return undefined;
	if (caseName !== undefined && !CASE_NAME.test(caseName)) return undefined;
	return {
		module,
		eval: name,
		...(caseName === undefined ? {} : { case: caseName }),
		...(point === undefined ? {} : { point }),
	};
}

export type EvalReport = {
	cells: number;
	left: { case: string; point: string }[];
	accepted: boolean;
	results: {
		case: string;
		point: string;
		change: string;
		verdict: "pass" | "fail";
		agrees: boolean;
	}[];
};

export function exitOf(report: EvalReport | undefined): 0 | 1 | 2 {
	if (report === undefined || report.results.length < report.cells) return 2;
	return report.results.some((r) => !r.agrees) ? 1 : 0;
}

export type EvalSignal = Signal | "SIGKILL";

export type Spawned = Promise<number> & {
	kill?: (signal: EvalSignal) => unknown;
};

export type Spawner = (
	argv: string[],
	cwd: string,
	env: Record<string, string>,
	write: (text: string) => void,
) => Spawned;

const GROUPED = process.platform !== "win32";

export const TEARDOWN_BOUND = 10_000;

export const LIFELINE = `
const { spawn } = require("node:child_process");
const [command, ...rest] = process.argv.slice(1);
for (const signal of ${JSON.stringify(SIGNALS.map(([signal]) => signal))}) process.on(signal, () => {});
let orphaned = false;
const child = spawn(command, rest, { stdio: ["ignore", "inherit", "inherit"] });
child.on("exit", (code) => { if (!orphaned) process.exit(code ?? 2); });
child.on("error", () => { if (!orphaned) process.exit(2); });
const group = (signal) => { try { process.kill(-process.pid, signal); } catch {} };
process.stdin.on("error", () => {});
process.stdin.on("end", () => {
	orphaned = true;
	group("SIGTERM");
	setTimeout(() => group("SIGKILL"), ${TEARDOWN_BOUND});
});
process.stdin.resume();
`;

export const groupedCommand = (
	argv: readonly string[],
): [string, ...string[]] =>
	(GROUPED ? [process.execPath, "-e", LIFELINE, ...argv] : [...argv]) as [
		string,
		...string[],
	];

export const spawned: Spawner = (argv, cwd, env, write) => {
	const [command, ...rest] = groupedCommand(argv);
	const child = spawn(command, rest, {
		cwd,
		env,
		stdio: ["pipe", "pipe", "pipe"],
		detached: GROUPED,
	});
	const closed = new Promise<number>((done) => {
		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (text: string) => write(text));
		child.stderr.on("data", (text: string) => write(text));
		child.on("close", (code) => done(code ?? 2));
		child.on("error", () => done(2));
	});
	return Object.assign(closed, {
		kill: (signal: EvalSignal) => {
			if (GROUPED && child.pid !== undefined) {
				try {
					return process.kill(-child.pid, signal);
				} catch {}
			}
			return child.kill(signal);
		},
	});
};

export function vitestEntry(root: string): string | undefined {
	for (let dir = root; ; dir = dirname(dir)) {
		const vitest = join(dir, "node_modules", "vitest");
		if (existsSync(join(vitest, "package.json"))) {
			const entry = join(vitest, "vitest.mjs");
			return existsSync(entry) ? entry : undefined;
		}
		if (dirname(dir) === dir) return undefined;
	}
}

export async function runEval(
	root: string,
	file: string,
	selection: {
		case?: string | undefined;
		point?: string | undefined;
		change?: string | undefined;
		accept?: boolean | undefined;
	},
	env: Readonly<Record<string, string | undefined>>,
	write: (text: string) => void,
	spawner: Spawner = spawned,
	{
		signals,
		bound = TEARDOWN_BOUND,
	}: { signals?: Signals | undefined; bound?: number } = {},
): Promise<{ code: number; report: EvalReport | undefined }> {
	const entry = vitestEntry(root);
	if (entry === undefined) {
		write(
			`psytogen: eval: no vitest under ${root}; install the project's dependencies\n`,
		);
		return { code: 2, report: undefined };
	}
	const scratch = mkdtempSync(join(tmpdir(), "psytogen-eval-"));
	const reportPath = join(scratch, "report.json");
	try {
		const childEnv: Record<string, string> = {};
		for (const [key, value] of Object.entries(env)) {
			if (value !== undefined) childEnv[key] = value;
		}
		delete childEnv[EVAL_ENV.case];
		delete childEnv[EVAL_ENV.point];
		delete childEnv[EVAL_ENV.change];
		delete childEnv[EVAL_ENV.accept];
		childEnv[EVAL_ENV.runs] = join(root, EVAL_RUNS_DIR);
		if (selection.accept === true) childEnv[EVAL_ENV.accept] = "1";
		if (selection.case !== undefined) childEnv[EVAL_ENV.case] = selection.case;
		if (selection.point !== undefined)
			childEnv[EVAL_ENV.point] = selection.point;
		if (selection.change !== undefined)
			childEnv[EVAL_ENV.change] = selection.change;
		childEnv[EVAL_ENV.report] = reportPath;
		const child = spawner(
			[
				process.execPath,
				entry,
				"run",
				"--config",
				"vitest.evals.config.ts",
				file,
			],
			root,
			childEnv,
			write,
		);
		let heard: number | undefined;
		let backstop: ReturnType<typeof setTimeout> | undefined;
		const listeners = SIGNALS.map(([signal, n]) => {
			const listener = () => {
				child.kill?.(signal);
				if (heard !== undefined) return;
				heard = 128 + n;
				backstop = setTimeout(() => child.kill?.("SIGKILL"), bound);
			};
			return [signal, listener] as const;
		});
		for (const [signal, listener] of listeners) signals?.on(signal, listener);
		try {
			await child;
		} finally {
			if (backstop !== undefined) clearTimeout(backstop);
			for (const [signal, listener] of listeners)
				signals?.off(signal, listener);
		}
		const report = existsSync(reportPath)
			? (JSON.parse(readFileSync(reportPath, "utf8")) as EvalReport)
			: undefined;
		return { code: heard ?? exitOf(report), report };
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

export type AcceptTarget = {
	module: string;
	modulePath: string;
	eval: string;
	flow: string;
	cases: readonly string[] | undefined;
	points: readonly string[] | undefined;
	changes: readonly string[] | undefined;
};

export function acceptRun(
	root: string,
	target: AcceptTarget,
	runFile: string,
	seen?: Seen,
):
	| { case: string; point: string; change: string; verdict: "pass" | "fail" }
	| { refused: string } {
	const name = `${target.module}.${target.eval}`;
	const dir = join(root, EVAL_RUNS_DIR);
	const prefix = `${encodeURIComponent(name)}/`;
	const rooted = `${EVAL_RUNS_DIR}/`;
	if (runFile.startsWith(rooted)) runFile = runFile.slice(rooted.length);
	const not = { refused: `${runFile} is not a run of ${name}` };
	if (!runFile.startsWith(prefix) || runFile.slice(prefix.length).includes("/"))
		return not;
	if (!ownIn(root, join(EVAL_RUNS_DIR, runFile)))
		return { refused: `${runFile} ${NOT_OWN}; nothing written` };
	let bytes: Buffer;
	try {
		bytes = readFileSync(join(dir, runFile));
	} catch (error) {
		const code = (error as { code?: unknown }).code;
		return {
			refused: `${runFile} cannot be read: ${code === "ENOENT" ? "no such run file" : typeof code === "string" ? code : firstLineOf(error)}`,
		};
	}
	if (seen !== undefined && hashOf(bytes) !== seen.run)
		return {
			refused: `${runFile} changed since it was read; nothing written, read it again`,
		};
	let record: unknown;
	try {
		record = JSON.parse(bytes.toString("utf8"));
	} catch (error) {
		return { refused: `${runFile} cannot be read: ${firstLineOf(error)}` };
	}
	if (
		typeof record === "object" &&
		record !== null &&
		"eval" in record &&
		record.eval !== name
	)
		return not;
	const run = readEvalRun(dir, name, runFile);
	if (run === undefined)
		return {
			refused: `${runFile} cannot be read: not a run record of this form, naming its case and holding its spend, person, answers and replayed facts; run the eval and accept again`,
		};
	if (run.state === "current" || run.state === "interrupted")
		return {
			refused: `${runFile} has not ended: only a finished run is accepted`,
		};
	const entry = evalRunResult(run);
	if (entry === undefined)
		return { refused: `${runFile} failed: only a finished run is accepted` };
	const { cases, points, changes } = target;
	if (
		cases === undefined ||
		points === undefined ||
		changes === undefined ||
		!cases.includes(run.case) ||
		!points.includes(run.point) ||
		!changes.includes(run.change)
	)
		return {
			refused: `${runFile}'s ${run.case} at ${run.point} under ${run.change} is not among the eval's`,
		};
	const result = evalResultFile(target.modulePath, target.eval);
	if (!ownIn(root, result))
		return { refused: `${result} ${NOT_OWN}; nothing written` };
	if (seen !== undefined && contentSeen(join(root, result)) !== seen.result)
		return {
			refused: `${result} changed since it was read; nothing written, read it again`,
		};
	const written = Effect.runSyncExit(
		writeResults(
			join(root, result),
			{ eval: target.eval, flow: target.flow, cases, points, changes },
			[entry],
		),
	);
	if (Exit.isFailure(written)) {
		const error = Cause.squash(written.cause);
		const code = (error as { code?: unknown }).code;
		return {
			refused: `${result} cannot be written (${typeof code === "string" ? code : firstLineOf(error)}); nothing written`,
		};
	}
	return {
		case: entry.case,
		point: entry.point,
		change: entry.change,
		verdict: entry.verdict,
	};
}

const NOT_OWN = "is a link, no file of its own or out of the root";

export const present = (path: string): boolean => {
	try {
		lstatSync(path);
		return true;
	} catch {
		return false;
	}
};

export function ownIn(root: string, file: string): boolean {
	const path = join(root, file);
	try {
		const stat = lstatSync(path);
		if (!stat.isFile() || stat.nlink > 1) return false;
	} catch (error) {
		if ((error as { code?: unknown }).code !== "ENOENT") return false;
	}
	let dir = dirname(path);
	while (!present(dir)) {
		if (dirname(dir) === dir) return false;
		dir = dirname(dir);
	}
	try {
		const base = realpathSync(root);
		const real = realpathSync(dir);
		return real === base || real.startsWith(`${base}${sep}`);
	} catch {
		return false;
	}
}

export type Seen = { readonly run: string; readonly result: string };

const hashOf = (bytes: string | Buffer): string =>
	createHash("sha256").update(bytes).digest("hex");

export function contentSeen(path: string): string {
	try {
		return hashOf(readFileSync(path));
	} catch (error) {
		if ((error as { code?: unknown }).code === "ENOENT") return "none";
		throw error;
	}
}

export type EvalAnswer = {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
};

export type EvalHow = {
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly write: (text: string) => void;
	readonly signals?: Signals | undefined;
	readonly spawner?: Spawner | undefined;
	readonly seen?: Seen | undefined;
};

export type EvalAsked = Pick<
	EvalParsed,
	| "module"
	| "eval"
	| "case"
	| "point"
	| "change"
	| "accept"
	| "acceptRun"
	| "root"
>;

const refusedWith = (line: string): EvalAnswer => ({
	code: 2,
	stdout: "",
	stderr: `psytogen: ${line}\n`,
});

export async function evalAnswer(
	asked: EvalAsked,
	how: EvalHow,
): Promise<EvalAnswer> {
	const name = `${asked.module}.${asked.eval}`;
	let root: string;
	let file: string;
	let result: string;
	let accepting: AcceptTarget | undefined;
	try {
		const resolved = await resolveRoot(resolve(how.cwd, asked.root), how.cwd);
		const { manifest } = await extract(resolved.root, {
			service: resolved.service ?? findService(resolved.root),
		});
		const module = manifest.modules.find((m) => m.name === asked.module);
		if (module === undefined)
			return refusedWith(
				`eval: no module ${asked.module}; the modules: ${manifest.modules.map((m) => m.name).join(", ")}`,
			);
		root = resolved.root;
		file = evalFile(module.path, asked.eval);
		result = evalResultFile(module.path, asked.eval);
		if (asked.acceptRun !== undefined) {
			const sighted = sightEvals(
				root,
				manifest,
				readEvalResults,
				readEvalCases,
			).find((e) => e.module === asked.module && e.name === asked.eval);
			accepting = {
				module: asked.module,
				modulePath: module.path,
				eval: asked.eval,
				flow:
					module.evals?.find((e) => e.name === asked.eval)?.flow ?? asked.eval,
				cases: sighted?.cases,
				points: sighted?.points?.map((p) => p.name),
				changes: sighted?.changes,
			};
		}
	} catch (error) {
		return refusedWith(firstLine(messageOf(error)));
	}
	if (!existsSync(join(root, file)))
		return refusedWith(
			`eval: no eval ${name}: no ${file} (add it with psytogen add eval ${name})`,
		);
	try {
		committedResults(join(root, result), asked.eval);
	} catch (error) {
		return refusedWith(`eval: ${firstLine(messageOf(error))}`);
	}
	if (asked.acceptRun !== undefined && accepting !== undefined) {
		const listed = readEvalCases(dirname(join(root, file)), dirname(file));
		if (listed.refused !== undefined) return refusedWith(listed.refused);
		const accepted = acceptRun(root, accepting, asked.acceptRun, how.seen);
		if ("refused" in accepted) return refusedWith(`eval: ${accepted.refused}`);
		return {
			code: 0,
			stdout: `${cellAddress(name, accepted)} under ${accepted.change}: ${accepted.verdict} · accepted from ${asked.acceptRun}\n`,
			stderr: "",
		};
	}
	const { code, report } = await runEval(
		root,
		file,
		{
			case: asked.case,
			point: asked.point,
			change: asked.change,
			accept: asked.accept,
		},
		how.env,
		how.write,
		how.spawner,
		{ signals: how.signals },
	);
	const stdout = [
		...(report?.results ?? []).map((r) => {
			const at = cellAddress(name, r);
			const note = report?.accepted
				? " · accepted"
				: r.agrees
					? ""
					: ` · differs from the committed result; accept it with psytogen eval ${at} --change ${r.change} --accept`;
			return `${at} under ${r.change}: ${r.verdict}${note}\n`;
		}),
		...(report?.left ?? []).map(
			(l) =>
				`${cellAddress(name, l)}: left out, the case's history never reaches the point\n`,
		),
	].join("");
	return {
		code,
		stdout,
		stderr:
			code === 2
				? `psytogen: eval: ${name} did not finish: ${report?.results.length ?? 0} of ${report?.cells ?? "its"} cells ran\n`
				: "",
	};
}
