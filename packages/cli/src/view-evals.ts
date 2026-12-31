import { execFile } from "node:child_process";
import {
	closeSync,
	fstatSync,
	lstatSync,
	openSync,
	readdirSync,
	readSync,
	realpathSync,
	statSync,
} from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import {
	agreement,
	CASE_NAME,
	caseFile,
	ErasedHistory,
	EVAL_RUNS_DIR,
	type EvalResult,
	type EvalRun,
	evalRunResult,
	type History,
	historyAt,
	type ListedCaseHead,
	type ListedCell,
	type Liveness,
	listedCells,
	outcomeFile,
	type PersonIs,
	RECORDED_CASE,
	readEvalResults,
	readEvalRun,
	readEvalRuns,
	standingCosts,
	strayIn,
	thisMachine,
	type WaitAnswered,
} from "@psytogen/flow";
import {
	type EvalPass,
	type EvalPoint,
	type EvalSighting,
	evalDirectory,
	evalResultFile,
	type Manifest,
	passText,
	pointsText,
	type UnacceptedEval,
} from "@psytogen/mapper";
import {
	type CommitRead,
	EVAL_RUNS_A_PAGE,
	type EvalRead,
	type EvalsRead,
	failedAs,
	heldKey,
} from "@psytogen/observatory/model";
import { Effect } from "effect";
import { gitAt } from "./against.js";
import { contentSeen, evalTarget } from "./eval.js";
import { givenIn, limitOf } from "./view-running.js";
import type { Read, ReadAnswer } from "./view-server.js";

export type DeclaredEval = {
	readonly name: string;
	readonly module: string;
	readonly modulePath: string;
	readonly eval: string;
	readonly flow: string;
	readonly cases?: readonly string[] | undefined;
	readonly points?: readonly EvalPoint[] | undefined;
	readonly changes?: readonly string[] | undefined;
	readonly pass?: EvalPass | undefined;
	readonly unaccepted?: boolean;
};

export const declaredEvals = (
	manifest: Manifest,
	unaccepted: readonly UnacceptedEval[] = [],
): DeclaredEval[] =>
	manifest.modules.flatMap((m) =>
		(m.evals ?? []).map((e) => ({
			name: `${m.name}.${e.name}`,
			module: m.name,
			modulePath: m.path,
			eval: e.name,
			flow: e.flow,
			cases: e.cases,
			points: e.points,
			changes: e.changes,
			pass: e.pass,
			unaccepted: unaccepted.some(
				(n) => n.module === m.name && n.eval === e.name,
			),
		})),
	);

const listingOf = (
	root: string,
	e: DeclaredEval,
): {
	cases: readonly ListedCaseHead[];
	cells: readonly ListedCell[];
	left: readonly { case: string; point: string }[];
	cuts: readonly { case: string; point: string; cutAt: number }[];
	refused: string | null;
} => {
	if (e.points === undefined || e.changes === undefined)
		return { cases: [], cells: [], left: [], cuts: [], refused: null };
	const dir = evalDirectory(e.modulePath, e.eval);
	const listed = listedCells(
		join(root, dir),
		e.eval,
		Object.fromEntries(e.points.map(({ name, ...point }) => [name, point])),
		e.changes,
		dir,
	);
	return "refused" in listed
		? { cases: [], cells: [], left: [], cuts: [], refused: listed.refused }
		: { ...listed, refused: null };
};

type Placed = "absent" | "elsewhere" | "here";

const placed = (root: string, file: string): Placed => {
	const path = join(root, file);
	try {
		lstatSync(path);
	} catch {
		return "absent";
	}
	try {
		const real = realpathSync(path);
		return real.startsWith(`${realpathSync(root)}${sep}`) &&
			statSync(real).isFile()
			? "here"
			: "elsewhere";
	} catch {
		return "elsewhere";
	}
};

export const ownDirectory = (root: string, dir: string): Placed => {
	const path = join(root, dir);
	try {
		if (!lstatSync(path).isDirectory()) return "elsewhere";
	} catch {
		return "absent";
	}
	return inside(root, path) ? "here" : "elsewhere";
};

const committedOf = (root: string, e: DeclaredEval): EvalSighting["result"] => {
	const file = evalResultFile(e.modulePath, e.eval);
	const at = placed(root, file);
	return at === "absent"
		? null
		: at === "elsewhere"
			? "unreadable"
			: readEvalResults(root, file);
};

const resultSeenOf = (root: string, e: DeclaredEval): string => {
	const file = evalResultFile(e.modulePath, e.eval);
	return placed(root, file) === "elsewhere"
		? "unreadable"
		: contentSeen(join(root, file));
};

const gitSays = (
	root: string,
	args: readonly string[],
): Promise<string | undefined> =>
	new Promise((resolve) =>
		execFile(
			"git",
			[...gitAt(root), "--literal-pathspecs", "--no-optional-locks", ...args],
			{ encoding: "utf8", maxBuffer: 1024 * 1024 },
			(error, out) => resolve(error === null ? out.trim() : undefined),
		),
	);

export const commitOf = async (
	root: string,
	file: string,
): Promise<CommitRead | null | "no repository"> => {
	const from = relative(root, join(root, file));
	if (from === "" || from.startsWith("..") || isAbsolute(from)) return null;
	const [last, status] = await Promise.all([
		gitSays(root, [
			"-c",
			"log.showSignature=false",
			"log",
			"-1",
			"--decorate-refs=refs/:",
			"--format=%h %cI %D",
			"--",
			from,
		]),
		gitSays(root, ["status", "--porcelain", "--", from]),
	]);
	if (status === undefined) return "no repository";
	const [id, time, marks] = (last ?? "").split(" ");
	const at = new Date(time ?? "");
	return id === undefined ||
		!/^[0-9a-f]{4,}$/.test(id) ||
		Number.isNaN(at.getTime())
		? null
		: {
				id,
				at: at.toISOString(),
				changed: status !== "",
				shallow: marks === "grafted",
			};
};

const historyOf = (
	root: string,
	e: DeclaredEval,
	caseName: string,
): {
	file: string;
	history: History | null | "unreadable" | { readonly refused: string };
} => {
	const file = `${evalDirectory(e.modulePath, e.eval)}/${caseFile(caseName)}`;
	const at = placed(root, file);
	if (at !== "here")
		return { file, history: at === "absent" ? null : "unreadable" };
	try {
		return {
			file,
			history: Effect.runSync(
				historyAt(join(root, file), () =>
					Effect.fail(new Error(`${file} is gone`)),
				),
			),
		};
	} catch (error) {
		return {
			file,
			history:
				error instanceof ErasedHistory ? { refused: error.why } : "unreadable",
		};
	}
};

const runFilesOf = (runs: string | null, name: string): number => {
	if (runs === null) return 0;
	try {
		return readdirSync(join(runs, encodeURIComponent(name))).filter((entry) =>
			entry.endsWith(".json"),
		).length;
	} catch {
		return 0;
	}
};

const inside = (base: string, path: string): boolean => {
	try {
		return realpathSync(path).startsWith(`${realpathSync(base)}${sep}`);
	} catch {
		return false;
	}
};

export const awayIn = (
	base: string,
	runs: string,
	name: string,
): string | undefined => {
	const at = encodeURIComponent(name);
	try {
		lstatSync(join(runs, at));
	} catch {
		return undefined;
	}
	return inside(base, join(runs, at)) ? undefined : at;
};

const rowOf = (
	name: string,
	run: EvalRun,
	committed: readonly EvalResult[],
	runs: string,
) => {
	const result = evalRunResult(run);
	const line =
		result === undefined ? undefined : agreement(name, result, committed);
	return {
		eval: run.eval,
		flow: run.flow,
		case: run.case,
		point: run.point,
		change: run.change,
		started: run.started,
		file: run.file,
		seen: contentSeen(join(runs, run.file)),
		state: run.state,
		...(run.ended === undefined ? {} : { ended: run.ended }),
		...(run.took === undefined ? {} : { took: run.took }),
		...(run.error === undefined ? {} : { error: run.error }),
		...(result === undefined
			? {}
			: {
					result,
					agrees: line === undefined,
					...(line === undefined ? {} : { differs: line }),
				}),
	};
};

const nameOf = (read: string, given: ReadonlyMap<string, string>): string => {
	const name = given.get("name");
	if (name === undefined || name === "")
		return `${read} takes name, an eval as <Module>.<eval>`;
	const target = evalTarget(name);
	return target === undefined ||
		target.case !== undefined ||
		target.point !== undefined
		? `${read} takes name, an eval as <Module>.<eval>`
		: name;
};

const RUN_FILE = /^[^/\\\0]+\/[^/\\\0]+\.json$/;

const runFileOf = (name: string, file: string | undefined): boolean =>
	file !== undefined &&
	RUN_FILE.test(file) &&
	file.startsWith(`${encodeURIComponent(name)}/`);

const instantOf = (at: number): string | undefined => {
	const when = new Date(at);
	return Number.isNaN(when.getTime()) ? undefined : when.toISOString();
};

type Kept = {
	readonly seq: number;
	readonly kind: string;
	readonly payload: unknown;
	readonly recordedAt: string;
};

type Held =
	| "unreadable"
	| { readonly kept: false }
	| {
			readonly kept: true;
			readonly facts: readonly Kept[];
			readonly person: PersonIs;
			readonly answers: readonly WaitAnswered[];
			readonly answered: {
				readonly recording: number;
				readonly person: number;
				readonly first: number | null;
			};
	  };

const heldOf = (run: EvalRun | undefined): Held => {
	if (run === undefined) return "unreadable";
	const { answers, person } = run;
	if (
		run.replayed === undefined ||
		answers === undefined ||
		person === undefined
	)
		return { kept: false };
	const facts: Kept[] = [];
	for (const fact of run.replayed) {
		const recordedAt = instantOf(fact.at);
		if (recordedAt === undefined) return "unreadable";
		facts.push({
			seq: fact.seq,
			kind: fact.kind,
			payload: fact.payload,
			recordedAt,
		});
	}
	const theirs = answers.filter((a) => a.by === "person");
	return {
		kept: true,
		facts: facts.sort((a, b) => a.seq - b.seq),
		person,
		answers,
		answered: {
			recording: answers.length - theirs.length,
			person: theirs.length,
			first: theirs[0]?.seq ?? null,
		},
	};
};

export const TEXT_MOST = 4096;

export const CASE_RULE = "a-z, 0-9 and -, a letter first, at most 64";

export const OUTCOME_RULE = {
	most: TEXT_MOST,
	refused: /(?![\t\n])\p{Cc}|\p{Cs}|[\u202a-\u202e\u2066-\u2069]/u,
	words: `plain words of at most ${TEXT_MOST.toLocaleString("en")} bytes, as Evals shows them whole: no control character but a line break or a tab, and no direction override`,
} as const;

export type OutcomeRuleRead = {
	readonly most: number;
	readonly refused: string;
	readonly rule: string;
};

const OUTCOME_SENT: OutcomeRuleRead = {
	most: OUTCOME_RULE.most,
	refused: OUTCOME_RULE.refused.source,
	rule: OUTCOME_RULE.words,
};

export type OutcomeRead = {
	readonly words: string;
	readonly cut: boolean;
} | null;

/** The bound and the three more bytes a last character may take. */
const OUTCOME_READ = TEXT_MOST + 3;

const OUTCOME_WHOLE = 2 * TEXT_MOST;

const outcomeOf = (
	root: string,
	e: DeclaredEval,
	caseName: string,
	listed: readonly ListedCaseHead[],
): OutcomeRead => {
	const dir = evalDirectory(e.modulePath, e.eval);
	if (
		!listed.some((each) => each.name === caseName && each.outcome) ||
		placed(root, `${dir}/${outcomeFile(caseName)}`) !== "here"
	)
		return null;
	const file = openSync(join(root, dir, outcomeFile(caseName)), "r");
	let whole: boolean;
	let read: Buffer;
	try {
		whole = fstatSync(file).size <= OUTCOME_WHOLE;
		const into = Buffer.alloc(whole ? OUTCOME_WHOLE : OUTCOME_READ);
		read = into.subarray(0, readSync(file, into, 0, into.length, 0));
	} finally {
		closeSync(file);
	}
	const text = new TextDecoder().decode(read, { stream: !whole });
	const bytes = Buffer.from(whole ? text.trim() : text.trimStart());
	if (whole && bytes.length <= TEXT_MOST)
		return { words: bytes.toString(), cut: false };
	let end = Math.min(TEXT_MOST, bytes.length);
	while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1;
	return { words: bytes.subarray(0, end).toString(), cut: true };
};

const json = (value: unknown): ReadAnswer => ({
	kind: "json",
	text: JSON.stringify(value),
});

const refused = (line: string): ReadAnswer => ({ kind: "refused", text: line });

export type EvalsStart = {
	root: string;
	declared: () => readonly DeclaredEval[];
	runs?: string | null;
	liveness?: Liveness;
};

export function evalReads(
	start: EvalsStart,
): Readonly<Record<"evals" | "eval" | "evalRuns", Read>> {
	const runs =
		start.runs === null
			? null
			: (start.runs ?? join(start.root, EVAL_RUNS_DIR));
	const listings = new WeakMap<DeclaredEval, ReturnType<typeof listingOf>>();
	const listedOnce = (e: DeclaredEval) => {
		const kept = listings.get(e) ?? listingOf(start.root, e);
		listings.set(e, kept);
		return kept;
	};
	const entryOf = (e: DeclaredEval) => ({
		name: e.name,
		module: e.module,
		eval: e.eval,
		flow: e.flow,
		points: e.points ?? null,
		changes: e.changes ?? null,
		pass: e.pass ?? null,
		pointsText: e.points === undefined ? null : pointsText(e.points),
		passText: e.pass === undefined ? null : passText(e.pass),
		...listedOnce(e),
		unaccepted: e.unaccepted === true,
		committed: committedOf(start.root, e),
		directory: evalDirectory(e.modulePath, e.eval),
		resultFile: evalResultFile(e.modulePath, e.eval),
		resultSeen: resultSeenOf(start.root, e),
		runFiles: runFilesOf(runs, e.name),
	});
	const found = (name: string) => start.declared().find((e) => e.name === name);
	return {
		evals: async (rest, query) => {
			if (rest.length > 0) return undefined;
			const given = givenIn("evals", query, []);
			if (typeof given === "string") return refused(given);
			const declared = start.declared();
			const commits = await Promise.all(
				declared.map((e) =>
					commitOf(start.root, evalResultFile(e.modulePath, e.eval)),
				),
			);
			return json({
				runs: EVAL_RUNS_DIR,
				caseName: { pattern: CASE_NAME.source, rule: CASE_RULE },
				outcome: OUTCOME_SENT,
				evals: declared.map((e, k) => ({
					...entryOf(e),
					commit: commits[k] ?? null,
				})),
			});
		},
		eval: async (rest, query) => {
			if (rest.length > 0) return undefined;
			const given = givenIn("eval", query, [
				"name",
				"case",
				"after",
				"limit",
				"run",
			]);
			if (typeof given === "string") return refused(given);
			const name = nameOf("eval", given);
			if (name !== given.get("name")) return refused(name);
			const caseName = given.get("case") ?? RECORDED_CASE;
			if (!CASE_NAME.test(caseName))
				return refused(`eval takes case, a case's name as ${CASE_NAME.source}`);
			const limit = limitOf(given.get("limit"));
			if (typeof limit === "string") return refused(limit);
			const text = given.get("after");
			const after =
				text === undefined
					? 0
					: /^[1-9]\d{0,15}$/.test(text)
						? Number(text)
						: -1;
			if (after < 0) return refused("after takes a seq of at least 1");
			const run = given.get("run");
			if (run !== undefined && !runFileOf(name, run))
				return refused("run takes a run's file as evalRuns names it, whole");
			const e = found(name);
			if (e === undefined) return json(null);
			let held: Held | undefined;
			if (run !== undefined && runs === null)
				return refused(`eval reads no run of ${name}: none is read here`);
			if (run !== undefined && runs !== null) {
				const stray =
					awayIn(start.runs ?? start.root, runs, name) ?? strayIn(runs, name);
				if (stray !== undefined)
					return refused(
						`eval reads no run of ${name} while ${EVAL_RUNS_DIR}/${stray} is a link or no file of its own`,
					);
				const asked = readEvalRun(runs, name, run);
				if (asked !== undefined && asked.case !== caseName)
					return refused(
						`eval reads a run with its own case alone: ${run} is a run of ${asked.case}, not ${caseName}`,
					);
				held = heldOf(asked);
			}
			const { file, history } = historyOf(start.root, e, caseName);
			const outcome = outcomeOf(start.root, e, caseName, listedOnce(e).cases);
			if (history === null || history === "unreadable" || "refused" in history)
				return json({
					...entryOf(e),
					history: { file, case: caseName, outcome, read: history },
				});
			const kept = typeof held === "object" && held.kept ? held : undefined;
			const replayed = kept?.facts ?? [];
			const own = standingCosts(
				history.facts
					.filter((f) => f.entityId === history.id)
					.sort((a, b) => a.seq - b.seq),
			);
			const seqs = [...new Set([...own, ...replayed].map((f) => f.seq))]
				.filter((seq) => seq > after)
				.sort((a, b) => a - b)
				.slice(0, limit);
			const last = seqs.at(-1);
			const onPage = (seq: number) =>
				last !== undefined && seq > after && seq <= last;
			return json({
				...entryOf(e),
				history: {
					file,
					case: caseName,
					outcome,
					read: {
						id: history.id,
						count: own.length,
						others: history.facts.length - own.length,
						facts: own
							.filter((f) => onPage(f.seq))
							.map((f) => ({
								entityId: f.entityId,
								seq: f.seq,
								kind: f.kind,
								payload: f.payload,
								recordedAt: f.recordedAt.toISOString(),
								version: f.version,
							})),
						next: last === undefined || seqs.length < limit ? null : last,
					},
				},
				...(run === undefined || held === undefined
					? {}
					: {
							replayed: {
								run,
								read:
									kept === undefined
										? held
										: {
												kept: true,
												count: kept.facts.length,
												last: kept.facts.at(-1)?.seq ?? null,
												facts: kept.facts.filter((f) => onPage(f.seq)),
												person: kept.person,
												answers: kept.answers.filter((a) => onPage(a.seq)),
												answered: kept.answered,
											},
							},
						}),
			});
		},
		evalRuns: async (rest, query) => {
			if (rest.length > 0) return undefined;
			const given = givenIn("evalRuns", query, ["name", "before", "limit"]);
			if (typeof given === "string") return refused(given);
			const name = nameOf("evalRuns", given);
			if (name !== given.get("name")) return refused(name);
			const limit = limitOf(given.get("limit"));
			if (typeof limit === "string") return refused(limit);
			const before = given.get("before");
			if (before !== undefined && !runFileOf(name, before))
				return refused("before takes the next the page before answered, whole");
			const e = found(name);
			if (e === undefined) return json(null);
			if (runs === null) return json({ rows: [], next: null, unreadable: [] });
			const away = awayIn(start.runs ?? start.root, runs, name);
			const read =
				away === undefined
					? readEvalRuns(runs, name, {
							liveness: start.liveness ?? thisMachine(),
							...(before === undefined ? {} : { before }),
							limit,
						})
					: undefined;
			const stray = away ?? read?.stray;
			if (stray !== undefined || read === undefined)
				return refused(
					`evalRuns reads no run of ${name} while ${EVAL_RUNS_DIR}/${stray} is a link or no file of its own`,
				);
			const held = committedOf(start.root, e);
			const committed =
				held === null || held === "unreadable" || held.eval !== e.eval
					? []
					: held.results;
			return json({
				rows: read.runs.map((run) => rowOf(name, run, committed, runs)),
				next: read.next,
				unreadable: read.unreadable,
			});
		},
	};
}

export async function heldEvals(
	start: EvalsStart,
): Promise<Record<string, unknown>> {
	const reads = evalReads({ ...start, runs: null });
	const held: Record<string, unknown> = {};
	const ask = async <A>(
		read: "evals" | "eval" | "evalRuns",
		query: URLSearchParams,
		kept: (answer: A) => unknown = (answer) => answer,
	): Promise<A | undefined> => {
		const answer = await reads[read]([], query);
		const key = heldKey([read], query.toString());
		if (answer?.kind !== "json") {
			held[key] = failedAs(answer?.text ?? `${read} answered nothing`);
			return undefined;
		}
		const parsed = JSON.parse(answer.text) as A;
		held[key] = kept(parsed);
		return parsed;
	};
	const list = await ask<EvalsRead>("evals", new URLSearchParams());
	for (const e of list?.evals ?? []) {
		await ask(
			"evalRuns",
			new URLSearchParams({ name: e.name, limit: String(EVAL_RUNS_A_PAGE) }),
		);
		for (const name of e.cases.length === 0
			? [undefined]
			: e.cases.map((k) => k.name)) {
			let after: number | null = null;
			do {
				const query = new URLSearchParams({ name: e.name });
				if (name !== undefined) query.set("case", name);
				if (after !== null) query.set("after", String(after));
				const page = await ask<EvalRead | null>("eval", query, (p) =>
					p === null ? p : { name: p.name, history: p.history },
				);
				const read = page?.history.read;
				after =
					typeof read === "object" && read !== null && "next" in read
						? read.next
						: null;
			} while (after !== null);
		}
	}
	return held;
}
