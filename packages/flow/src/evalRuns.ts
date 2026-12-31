import {
	linkSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
} from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { Cause, Effect, Exit } from "effect";
import { describeFailure } from "./describe.js";
import type {
	Differing,
	EvalResult,
	EvalRunKept,
	EvalSpend,
	PersonIs,
	WaitAnswered,
} from "./eval.js";
import {
	evalConfig,
	isKind,
	isNumber,
	isObject,
	isPerson,
	spendIn,
	writeTemporary,
	writeWhole,
} from "./eval.js";
import type { JournalFact } from "./lifecycle.js";

export const EVAL_RUNS_DIR = ".psytogen/evals";

export interface EvalRunStart {
	readonly eval: string;
	readonly flow: string;
	readonly case: string;
	readonly point: string;
	readonly change: string;
}

export interface EvalRunRecord extends EvalRunStart {
	readonly started: string;
	readonly pid?: number;
	readonly host?: string;
	readonly ended?: string;
	readonly cutAt?: number;
	readonly until?: number;
	readonly verdict?: "pass" | "fail";
	readonly by?: "outcome";
	readonly score?: number;
	readonly reason?: string;
	readonly spend?: EvalSpend;
	readonly differing?: ReadonlyArray<Differing>;
	readonly person?: PersonIs;
	readonly answers?: ReadonlyArray<WaitAnswered>;
	readonly replayed?: ReadonlyArray<JournalFact>;
	readonly error?: string;
}

export interface EvalRun extends EvalRunRecord {
	readonly file: string;
	readonly state: "current" | "interrupted" | "completed" | "failed";
	readonly took?: number;
}

export interface EvalRuns {
	readonly runs: ReadonlyArray<EvalRun>;
	readonly unreadable: ReadonlyArray<string>;
	readonly next: string | null;
	readonly stray?: string;
}

export interface Liveness {
	readonly host: string;
	readonly alive: (pid: number) => boolean;
}

export const processAlive = (pid: number): boolean => {
	if (!Number.isSafeInteger(pid) || pid <= 0) return true;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as { code?: string }).code !== "ESRCH";
	}
};

export const thisMachine = (): Liveness => ({
	host: hostname(),
	alive: processAlive,
});

export const liveness = (run: EvalRun, check: Liveness): EvalRun["state"] =>
	run.state === "current" &&
	run.host === check.host &&
	run.pid !== undefined &&
	!check.alive(run.pid)
		? "interrupted"
		: run.state;

export const evalRunsDir = (
	env?: Readonly<Record<string, string | undefined>>,
	cwd: string = process.cwd(),
): string => {
	const given = evalConfig("runs", env);
	if (given === undefined || given === "") return join(cwd, EVAL_RUNS_DIR);
	return isAbsolute(given) ? given : resolve(cwd, given);
};

const segment = (name: string): string => encodeURIComponent(name);

export const runFileName = (
	started: string,
	cell: Pick<EvalRunStart, "case" | "point" | "change">,
	n = 0,
): string =>
	`${started.replaceAll(":", "-").replaceAll(".", "-")}--${segment(cell.case)}--${segment(cell.point)}--${segment(cell.change)}${n === 0 ? "" : `-${n}`}.json`;

const text = (record: EvalRunRecord): string =>
	`${JSON.stringify(record, null, "\t")}\n`;

const replace = (path: string, record: EvalRunRecord): void =>
	writeWhole(path, text(record));

const create = (dir: string, record: EvalRunRecord): string => {
	mkdirSync(dir, { recursive: true });
	const temporary = join(dir, `.${process.pid}-${Date.now()}.tmp`);
	writeTemporary(temporary, text(record));
	try {
		for (let n = 0; ; n += 1) {
			const path = join(dir, runFileName(record.started, record, n));
			try {
				linkSync(temporary, path);
				return path;
			} catch (error) {
				if ((error as { code?: string }).code !== "EEXIST") throw error;
			}
		}
	} finally {
		rmSync(temporary, { force: true });
	}
};

const ended = (result: EvalResult) => {
	const { case: _case, point: _point, change: _change, ...rest } = result;
	return rest;
};

export const recordedRun = <A extends EvalResult & EvalRunKept, E, R>(
	dir: string,
	start: EvalRunStart,
	run: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
	Effect.suspend(() => {
		const started = new Date().toISOString();
		const head: EvalRunRecord = {
			eval: start.eval,
			flow: start.flow,
			case: start.case,
			point: start.point,
			change: start.change,
			started,
			pid: process.pid,
			host: hostname(),
		};
		const path = create(join(dir, segment(start.eval)), head);
		return run.pipe(
			Effect.onExit((exit) =>
				Effect.sync(() => {
					const at = new Date().toISOString();
					if (Exit.isSuccess(exit)) {
						replace(path, { ...head, ended: at, ...ended(exit.value) });
					} else if (!Cause.hasInterruptsOnly(exit.cause)) {
						replace(path, {
							...head,
							ended: at,
							error: describeFailure(Cause.squash(exit.cause)),
						});
					}
				}),
			),
		);
	});

const isInstant = (value: unknown): value is string =>
	typeof value === "string" && !Number.isNaN(Date.parse(value));

const isFact = (value: unknown): value is JournalFact =>
	isObject(value) &&
	isNumber(value.seq) &&
	typeof value.kind === "string" &&
	isObject(value.payload) &&
	isNumber(value.at);

const isAnswer = (value: unknown): value is WaitAnswered =>
	isObject(value) &&
	isNumber(value.seq) &&
	(value.by === "recording" || value.by === "person");

const tookIn = (
	answers: ReadonlyArray<WaitAnswered>,
	replayed: ReadonlyArray<JournalFact>,
): boolean => {
	const ends = new Set(
		replayed.filter((f) => f.kind === "wait_ended").map((f) => f.seq),
	);
	return answers.every((answer) => ends.has(answer.seq));
};

const recordOf = (value: unknown, name: string): EvalRunRecord | undefined => {
	if (!isObject(value)) return undefined;
	const { eval: of, flow, point, change, started, pid, host, ended } = value;
	if (
		of !== name ||
		typeof flow !== "string" ||
		typeof value.case !== "string" ||
		typeof point !== "string" ||
		typeof change !== "string" ||
		!isInstant(started) ||
		(pid !== undefined && !Number.isSafeInteger(pid)) ||
		(host !== undefined && typeof host !== "string")
	) {
		return undefined;
	}
	const start = {
		eval: of,
		flow,
		case: value.case,
		point,
		change,
		started,
		...(pid === undefined ? {} : { pid: pid as number }),
		...(host === undefined ? {} : { host: host as string }),
	};
	if (ended === undefined) return start;
	if (!isInstant(ended)) return undefined;
	if (typeof value.error === "string") {
		return { ...start, ended, error: value.error };
	}
	const {
		cutAt,
		until,
		verdict,
		by,
		score,
		reason,
		differing,
		person,
		answers,
		replayed,
	} = value;
	const spend = spendIn(value.spend);
	if (
		!isNumber(cutAt) ||
		(until !== undefined && !isNumber(until)) ||
		(verdict !== "pass" && verdict !== "fail") ||
		(by !== undefined && by !== "outcome") ||
		!isNumber(score) ||
		typeof reason !== "string" ||
		spend === undefined ||
		!Array.isArray(differing) ||
		!differing.every(
			(d: unknown) =>
				isObject(d) &&
				isNumber(d.seq) &&
				isKind(d.recorded) &&
				isKind(d.replayed),
		) ||
		!isPerson(person) ||
		!Array.isArray(answers) ||
		!answers.every(isAnswer) ||
		!Array.isArray(replayed) ||
		!replayed.every(isFact) ||
		!tookIn(answers, replayed)
	) {
		return undefined;
	}
	return {
		...start,
		ended,
		cutAt,
		...(until === undefined ? {} : { until }),
		verdict,
		...(by === undefined ? {} : { by }),
		score,
		reason,
		spend,
		differing: (differing as Array<Record<string, unknown>>).map((d) => ({
			seq: d.seq as number,
			recorded: d.recorded as string | null,
			replayed: d.replayed as string | null,
		})),
		person: person.model
			? { model: true, sight: person.sight }
			: { model: false },
		answers: answers.map(({ seq, by }) => ({ seq, by })),
		replayed: replayed.map(({ seq, kind, payload, at }) => ({
			seq,
			kind,
			payload,
			at,
		})),
	};
};

export const evalRunResult = (run: EvalRun): EvalResult | undefined =>
	run.state !== "completed" ||
	run.cutAt === undefined ||
	run.verdict === undefined ||
	run.score === undefined ||
	run.reason === undefined ||
	run.spend === undefined ||
	run.differing === undefined
		? undefined
		: {
				case: run.case,
				point: run.point,
				change: run.change,
				cutAt: run.cutAt,
				...(run.until === undefined ? {} : { until: run.until }),
				verdict: run.verdict,
				...(run.by === undefined ? {} : { by: run.by }),
				score: run.score,
				reason: run.reason,
				...(run.person === undefined ? {} : { person: run.person }),
				spend: run.spend,
				differing: run.differing,
			};

const runOf = (
	at: string,
	name: string,
	entry: string,
	check: Liveness | undefined,
): EvalRun | undefined => {
	let record: EvalRunRecord | undefined;
	try {
		record = recordOf(JSON.parse(readFileSync(join(at, entry), "utf8")), name);
	} catch {
		record = undefined;
	}
	if (record === undefined) return undefined;
	const file = `${segment(name)}/${entry}`;
	const state =
		record.ended === undefined
			? "current"
			: record.error === undefined
				? "completed"
				: "failed";
	return {
		...record,
		file,
		state:
			check === undefined ? state : liveness({ ...record, file, state }, check),
		...(record.ended === undefined
			? {}
			: { took: Date.parse(record.ended) - Date.parse(record.started) }),
	};
};

const runFiles = (
	dir: string,
	name: string,
): { readonly stray: string } | { readonly entries: ReadonlyArray<string> } => {
	const at = join(dir, segment(name));
	try {
		if (!lstatSync(at).isDirectory()) return { stray: segment(name) };
	} catch {
		return { entries: [] };
	}
	const files = readdirSync(at, { withFileTypes: true }).filter((entry) =>
		entry.name.endsWith(".json"),
	);
	const stray = files.find((entry) => !entry.isFile());
	return stray === undefined
		? { entries: files.map((entry) => entry.name) }
		: { stray: `${segment(name)}/${stray.name}` };
};

export const strayIn = (dir: string, name: string): string | undefined => {
	const files = runFiles(dir, name);
	return "stray" in files ? files.stray : undefined;
};

const newestFirst = (a: string, b: string): number => {
	const key = (entry: string) =>
		entry
			.slice(0, -".json".length)
			.replace(/-(\d+)$/, (_, n: string) => `\u0000${n.padStart(16, "0")}`);
	const [x, y] = [key(a), key(b)];
	if (x !== y) return x < y ? 1 : -1;
	return a < b ? 1 : a > b ? -1 : 0;
};

export const readEvalRun = (
	dir: string,
	name: string,
	file: string,
): EvalRun | undefined => {
	const prefix = `${segment(name)}/`;
	const entry = file.slice(prefix.length);
	return !file.startsWith(prefix) ||
		entry.includes("/") ||
		!entry.endsWith(".json") ||
		strayIn(dir, name) !== undefined
		? undefined
		: runOf(join(dir, segment(name)), name, entry, undefined);
};

export const readEvalRuns = (
	dir: string,
	name: string,
	page: {
		readonly liveness?: Liveness;
		readonly before?: string;
		readonly limit?: number;
	} = {},
): EvalRuns => {
	const files = runFiles(dir, name);
	if ("stray" in files)
		return { runs: [], unreadable: [], next: null, stray: files.stray };
	const at = join(dir, segment(name));
	const before = page.before?.slice(page.before.lastIndexOf("/") + 1);
	const listed = files.entries
		.filter((entry) => before === undefined || newestFirst(entry, before) > 0)
		.sort(newestFirst);
	const shown = page.limit === undefined ? listed : listed.slice(0, page.limit);
	const runs: Array<EvalRun> = [];
	const unreadable: Array<string> = [];
	for (const entry of shown) {
		const run = runOf(at, name, entry, page.liveness);
		if (run === undefined) unreadable.push(`${segment(name)}/${entry}`);
		else runs.push(run);
	}
	const last = shown.at(-1);
	return {
		runs,
		unreadable,
		next:
			last !== undefined && shown.length < listed.length
				? `${segment(name)}/${last}`
				: null,
	};
};

export const acceptRequested = (
	env?: Readonly<Record<string, string | undefined>>,
): boolean => evalConfig("accept", env) === "1";
