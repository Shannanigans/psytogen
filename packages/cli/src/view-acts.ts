import { mkdirSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
	CASE_NAME,
	CASES_DIR,
	caseFile,
	cellAddress,
	EVAL_RUNS_DIR,
	historyText,
	type InstanceRead,
	outcomeFile,
	over,
	readEvalCases,
	readEvalRun,
	strayIn,
	unstorable,
	writeNew,
} from "@psytogen/flow";
import { evalDirectory } from "@psytogen/mapper";
import { endAnswer } from "./end.js";
import { evalAnswer, evalTarget, present, type Spawner } from "./eval.js";
import type { Retries } from "./journal-resume.js";
import { type Rules, resumeAnswer } from "./resume.js";
import type { Signals } from "./signals.js";
import {
	awayIn,
	CASE_RULE,
	type DeclaredEval,
	OUTCOME_RULE,
	ownDirectory,
	TEXT_MOST,
} from "./view-evals.js";
import type { CaseHistory } from "./view-running.js";

/** At four bytes a character it still fits the body of an act. */
export const REASON_MOST = 1000;

export const CASE_BODY_MOST = 3 * TEXT_MOST;

type Stated = {
	readonly takes: readonly string[];
	readonly lane: "instances" | "evals" | "journal" | undefined;
	readonly authority: "engineer" | "person";
};

export const ACTS = {
	end: {
		takes: ["id", "state", "head", "reason"],
		lane: "instances",
		authority: "engineer",
	},
	resume: {
		takes: ["id", "state", "head"],
		lane: "instances",
		authority: "engineer",
	},
	run: {
		takes: ["eval", "case", "point", "change"],
		lane: "evals",
		authority: "engineer",
	},
	accept: {
		takes: ["eval", "run", "runSeen", "resultSeen"],
		lane: "evals",
		authority: "engineer",
	},
	case: {
		takes: ["eval", "id", "name", "head", "outcome"],
		lane: "evals",
		authority: "engineer",
	},
	stop: { takes: ["eval", "act"], lane: undefined, authority: "engineer" },
	resumeHeld: {
		takes: ["agentType", "shown"],
		lane: "journal",
		authority: "engineer",
	},
	migrate: {
		takes: ["target", "shown"],
		lane: "journal",
		authority: "engineer",
	},
	reprice: {
		takes: ["since", "until", "model", "adapter", "reason", "shown"],
		lane: "journal",
		authority: "engineer",
	},
	refold: { takes: ["shown"], lane: "journal", authority: "engineer" },
} as const satisfies Record<string, Stated>;

export type ActName = keyof typeof ACTS;

const isAct = (name: string): name is ActName => Object.hasOwn(ACTS, name);

export const laneOf = (name: string): Stated["lane"] =>
	isAct(name) ? ACTS[name].lane : undefined;

export const bodyMost = (name: string): number =>
	name === "case" ? CASE_BODY_MOST : TEXT_MOST;

export type ActAnswer = {
	readonly status: 200 | 202 | 400 | 409;
	readonly line: string;
	readonly over?: Promise<void>;
};

export type Caller = { readonly by: string | undefined };

export type Act = (body: string, caller: Caller) => Promise<ActAnswer>;

export type Seen = { readonly state: string; readonly head: number };

export type RowSeen = Seen & { readonly flow: string };

type Asked = Seen & { readonly id: string; readonly reason: string };

const HEAD = /^(?:0|[1-9][0-9]{0,14})$/;

const STRING = /"(?:[^"\\]|\\.)*"/g;

export const LINE_BREAK = /[\p{Cc}\p{Zl}\p{Zp}]/u;

const CONTENT = /^(?:none|[0-9a-f]{64})$/;

export function fieldsOf(
	name: ActName,
	text: string,
): Readonly<Record<string, string>> | string {
	const takes: readonly string[] = ACTS[name].takes;
	const each = `${name} takes ${takes.join(name === "stop" ? " or " : " and ")}, each a string`;
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return `${name} takes a JSON object: ${each}`;
	}
	if (typeof body !== "object" || body === null || Array.isArray(body))
		return each;
	const given = Object.entries(body);
	if (
		given.some(
			([key, value]) => !takes.includes(key) || typeof value !== "string",
		)
	)
		return each;
	if ((text.match(STRING)?.length ?? 0) !== given.length * 2)
		return `${name} takes each key once`;
	return Object.fromEntries(given) as Record<string, string>;
}

export const reasonRefused = (
	name: ActName,
	reason: string,
	what: string,
): string | undefined =>
	reason.trim() === ""
		? `${name} takes a reason: why it is ${what}`
		: [...reason].length > REASON_MOST
			? `the reason takes at most ${REASON_MOST} characters`
			: LINE_BREAK.test(reason)
				? "the reason is one line"
				: undefined;

export function actAsked(name: "end" | "resume", text: string): Asked | string {
	const read = fieldsOf(name, text);
	if (typeof read === "string") return read;
	const id = read.id ?? "";
	if (id === "" || unstorable(id) !== undefined)
		return `${name} takes an instance's id`;
	const state = read.state ?? "";
	const head = read.head ?? "";
	if (state === "" || !HEAD.test(head))
		return `${name} takes the state and head the page showed`;
	const seen = { id, state, head: Number(head) };
	if (name === "resume") return { ...seen, reason: "" };
	const reason = read.reason ?? "";
	return reasonRefused("end", reason, "ended") ?? { ...seen, reason };
}

export const actsOf = (
	row: Pick<InstanceRead, "state" | "life" | "flow">,
	retries: Retries,
	evaluated: ReadonlySet<string>,
): ("end" | "resume" | "case")[] => [
	...(over(row.life) ? [] : (["end"] as const)),
	...(row.state === "held" && Object.hasOwn(retries, row.flow)
		? (["resume"] as const)
		: []),
	...(evaluated.has(row.flow) ? (["case"] as const) : []),
];

export type ActsStart = {
	readonly url: string;
	readonly seen: (id: string) => Promise<Seen | null | string>;
	readonly rules: () => Rules;
	readonly said: (line: string) => void;
};

const lineOf = (said: string): string => said.trim().replace(/^psytogen: /, "");

export async function moved(
	start: Pick<ActsStart, "seen">,
	asked: Asked,
): Promise<string | undefined> {
	const now = await start.seen(asked.id);
	if (typeof now === "string") return now;
	if (now === null) return `no instance is recorded at ${asked.id}`;
	return now.state === asked.state && now.head === asked.head
		? undefined
		: `${asked.id} moved since the page read it ${asked.state} at seq ${asked.head}: it is ${now.state} at seq ${now.head}; nothing written, read it again`;
}

export function instanceActs(start: ActsStart): Record<"end" | "resume", Act> {
	const done = (line: string): ActAnswer => {
		start.said(line);
		return { status: 200, line };
	};
	return {
		end: async (text, { by }) => {
			const asked = actAsked("end", text);
			if (typeof asked === "string") return { status: 400, line: asked };
			const away = await moved(start, asked);
			if (away !== undefined) return { status: 409, line: away };
			const answer = await endAnswer(
				asked.id,
				{ by, reason: asked.reason },
				start.url,
			);
			return answer.code === 0
				? done(lineOf(answer.stdout))
				: { status: 409, line: lineOf(answer.stderr) };
		},
		resume: async (text, { by }) => {
			const asked = actAsked("resume", text);
			if (typeof asked === "string") return { status: 400, line: asked };
			const away = await moved(start, asked);
			if (away !== undefined) return { status: 409, line: away };
			const answer = await resumeAnswer(
				asked.id,
				{ by },
				start.url,
				start.rules(),
			);
			return answer.code === 0
				? done(lineOf(answer.stdout))
				: { status: 409, line: lineOf(answer.stderr) };
		},
	};
}

export type EvalActsStart = {
	readonly root: string;
	readonly declared: () => readonly DeclaredEval[];
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly said: (line: string) => void;
	readonly wrote: (text: string) => void;
	readonly told: () => void;
	readonly stopAct?: (act: string) => ActAnswer;
	readonly signals?: Signals | undefined;
	readonly spawner?: Spawner | undefined;
};

const declaredAs = (
	name: ActName,
	given: string | undefined,
	declared: readonly DeclaredEval[],
): DeclaredEval | string => {
	const target = given === undefined ? undefined : evalTarget(given);
	const found =
		target === undefined ||
		target.case !== undefined ||
		target.point !== undefined
			? undefined
			: declared.find((e) => e.name === given);
	return (
		found ?? `${name} takes eval, an eval the map declares as <Module>.<eval>`
	);
};

export function stoppable(outer: Signals | undefined): {
	readonly signals: Signals;
	readonly stop: () => boolean;
} {
	const heard = new Set<() => void>();
	let stopped = false;
	return {
		signals: {
			on: (signal, listener) => {
				outer?.on(signal, listener);
				if (signal !== "SIGINT") return;
				heard.add(listener);
				if (stopped) listener();
			},
			off: (signal, listener) => {
				outer?.off(signal, listener);
				heard.delete(listener);
			},
		},
		stop: () => {
			if (stopped) return false;
			stopped = true;
			for (const listener of heard) listener();
			return true;
		},
	};
}

export function evalActs(
	start: EvalActsStart,
): Record<"run" | "accept" | "stop", Act> {
	const runs = join(start.root, EVAL_RUNS_DIR);
	let going:
		| { readonly eval: string; readonly words: string; stop: () => boolean }
		| undefined;
	const done = (line: string): ActAnswer => {
		start.said(line);
		return { status: 200, line };
	};
	const linked = (act: ActName, e: DeclaredEval): ActAnswer | undefined => {
		const stray = awayIn(start.root, runs, e.name) ?? strayIn(runs, e.name);
		return stray === undefined
			? undefined
			: {
					status: 409,
					line: `${act} reads no run of ${e.name} while ${EVAL_RUNS_DIR}/${stray} is a link or no file of its own`,
				};
	};
	const asked = (e: DeclaredEval) => ({
		module: e.module,
		eval: e.eval,
		case: undefined,
		point: undefined,
		change: undefined,
		accept: false,
		acceptRun: undefined,
		root: start.root,
	});
	const how = {
		cwd: start.root,
		env: start.env,
		write: start.wrote,
		signals: start.signals,
		spawner: start.spawner,
	};
	return {
		run: async (text) => {
			const read = fieldsOf("run", text);
			if (typeof read === "string") return { status: 400, line: read };
			const e = declaredAs("run", read.eval, start.declared());
			if (typeof e === "string") return { status: 400, line: e };
			const cases = e.cases ?? [];
			if (read.case === undefined || !cases.includes(read.case))
				return {
					status: 400,
					line: `run takes case, one ${e.name} holds: ${cases.join(", ") || "none read"}`,
				};
			const points = (e.points ?? []).map((p) => p.name);
			if (read.point === undefined || !points.includes(read.point))
				return {
					status: 400,
					line: `run takes point, one ${e.name} declares: ${points.join(", ") || "none read"}`,
				};
			const changes = e.changes ?? [];
			if (read.change === undefined || !changes.includes(read.change))
				return {
					status: 400,
					line: `run takes change, one ${e.name} declares: ${changes.join(", ") || "none read"}`,
				};
			const away = linked("run", e);
			if (away !== undefined) return away;
			let printed = false;
			const heard = stoppable(start.signals);
			going = {
				eval: e.name,
				words: `${cellAddress(e.name, { case: read.case, point: read.point })} under ${read.change}`,
				stop: heard.stop,
			};
			const answer = await evalAnswer(
				{
					...asked(e),
					case: read.case,
					point: read.point,
					change: read.change,
				},
				{
					...how,
					signals: heard.signals,
					write: (said) => {
						printed = true;
						start.wrote(said);
					},
				},
			).finally(() => {
				going = undefined;
			});
			start.told();
			return answer.code === 0 || answer.code === 1
				? done(lineOf(answer.stdout))
				: {
						status: 409,
						line: `${
							answer.stderr === ""
								? `${e.name} was stopped (exit ${answer.code})`
								: lineOf(answer.stderr)
						}${printed ? "; its output is printed where psytogen view runs" : ""}`,
					};
		},
		accept: async (text) => {
			const read = fieldsOf("accept", text);
			if (typeof read === "string") return { status: 400, line: read };
			const e = declaredAs("accept", read.eval, start.declared());
			if (typeof e === "string") return { status: 400, line: e };
			const runSeen = read.runSeen ?? "";
			const resultSeen = read.resultSeen ?? "";
			if (!CONTENT.test(runSeen) || !CONTENT.test(resultSeen))
				return {
					status: 400,
					line: "accept takes runSeen and resultSeen as the page read them",
				};
			if (read.run === undefined)
				return {
					status: 400,
					line: "accept takes run, a run's file as the runs read names it",
				};
			const away = linked("accept", e);
			if (away !== undefined) return away;
			const run = read.run;
			if (readEvalRun(runs, e.name, run) === undefined)
				return {
					status: 409,
					line: `${e.name} has no such run here; read its runs again`,
				};
			const answer = await evalAnswer(
				{ ...asked(e), acceptRun: run },
				{ ...how, seen: { run: runSeen, result: resultSeen } },
			);
			start.told();
			return answer.code === 0
				? done(lineOf(answer.stdout))
				: { status: 409, line: lineOf(answer.stderr) };
		},
		stop: async (text) => {
			const read = fieldsOf("stop", text);
			if (typeof read === "string") return { status: 400, line: read };
			if (read.act !== undefined && start.stopAct !== undefined)
				return read.eval === undefined
					? start.stopAct(read.act)
					: { status: 400, line: "stop takes eval or act, not both" };
			const e = declaredAs("stop", read.eval, start.declared());
			if (typeof e === "string") return { status: 400, line: e };
			const run = going;
			if (run === undefined || run.eval !== e.name)
				return {
					status: 409,
					line: `no run of ${e.name} is going from this page`,
				};
			if (!run.stop())
				return { status: 409, line: `${run.words} is already stopping` };
			return done(
				`stopping ${run.words}: SIGINT sent to the Vitest it started, as Ctrl-C sends it`,
			);
		},
	};
}

export type CaseStart = {
	readonly root: string;
	readonly seen: (id: string) => Promise<RowSeen | null | string>;
	readonly history: (id: string) => Promise<CaseHistory>;
	readonly declared: () => readonly DeclaredEval[];
	readonly said: (line: string) => void;
	readonly told: () => void;
};

const codeOf = (error: unknown): string =>
	String((error as { code?: unknown }).code ?? "an error with no code");

const taken = (e: DeclaredEval, name: string): string =>
	`${e.name} holds a case ${name} already; nothing written, name another`;

type CasePlace = {
	readonly cases: string;
	readonly absent: boolean;
	readonly history: string;
	readonly outcome: string;
};

const casePlace = (
	root: string,
	e: DeclaredEval,
	dir: string,
	name: string,
): CasePlace | string => {
	const cases = `${dir}/${CASES_DIR}`;
	const own = ownDirectory(root, dir);
	if (own !== "here")
		return own === "absent"
			? `${dir} is not there: ${e.name}'s file is missing; nothing written`
			: `${dir} is a link or leads out of the project; nothing written`;
	const listed = readEvalCases(join(root, dir), dir);
	if (listed.refused !== undefined) return listed.refused;
	const at = ownDirectory(root, cases);
	if (at === "elsewhere")
		return `${cases} is a link or leads out of the project; nothing written`;
	const history = join(root, dir, caseFile(name));
	const outcome = join(root, dir, outcomeFile(name));
	if (
		listed.cases.includes(name) ||
		listed.outcomes.includes(name) ||
		present(history) ||
		present(outcome)
	)
		return taken(e, name);
	return {
		cases: join(root, cases),
		absent: at === "absent",
		history,
		outcome,
	};
};

export function caseAct(start: CaseStart): Record<"case", Act> {
	const refused = (status: 400 | 409, line: string): ActAnswer => ({
		status,
		line,
	});
	return {
		case: async (text, { by }) => {
			const read = fieldsOf("case", text);
			if (typeof read === "string") return refused(400, read);
			const e = declaredAs("case", read.eval, start.declared());
			if (typeof e === "string") return refused(400, e);
			const id = read.id ?? "";
			if (id === "" || unstorable(id) !== undefined)
				return refused(400, "case takes an instance's id");
			const head = read.head ?? "";
			if (!HEAD.test(head))
				return refused(400, "case takes the head the page showed");
			const name = read.name ?? "";
			if (!CASE_NAME.test(name))
				return refused(400, `case takes name, a case's name: ${CASE_RULE}`);
			const outcome = (read.outcome ?? "").trim();
			if (
				Buffer.byteLength(outcome) > OUTCOME_RULE.most ||
				OUTCOME_RULE.refused.test(outcome)
			)
				return refused(400, `the outcome takes ${OUTCOME_RULE.words}`);
			const dir = evalDirectory(e.modulePath, e.eval);
			const asked = casePlace(start.root, e, dir, name);
			if (typeof asked === "string") return refused(409, asked);
			const row = await start.seen(id);
			if (typeof row === "string") return refused(409, row);
			if (row === null) return refused(409, `no instance is recorded at ${id}`);
			if (row.flow !== e.flow)
				return refused(
					409,
					`${id} is an instance of ${row.flow}, and ${e.name} an eval of ${e.flow}; nothing written`,
				);
			const got = await start.history(id);
			if (got === null)
				return refused(409, `no flow was started at ${id}; nothing written`);
			if ("refused" in got) return refused(409, got.refused);
			if (got.shown.head !== Number(head))
				return refused(
					409,
					`${id} moved since the page read it at seq ${head}: it is at seq ${got.shown.head}; nothing written, read it again`,
				);
			const written = historyText(
				by === undefined ? got.history : { ...got.history, by },
			);
			const place = casePlace(start.root, e, dir, name);
			if (typeof place === "string") return refused(409, place);
			let made = false;
			const undo = (wrote: boolean) => {
				if (wrote) rmSync(place.history, { force: true });
				if (!made) return;
				try {
					rmdirSync(place.cases);
				} catch {}
			};
			try {
				if (place.absent) {
					mkdirSync(place.cases);
					made = true;
				}
				if (ownDirectory(start.root, `${dir}/${CASES_DIR}`) !== "here") {
					undo(false);
					return refused(
						409,
						`${dir}/${CASES_DIR} is a link or leads out of the project; nothing written`,
					);
				}
				writeNew(place.history, written);
			} catch (error) {
				undo(false);
				const code = codeOf(error);
				return refused(
					409,
					code === "EEXIST"
						? made || !place.absent
							? taken(e, name)
							: `${dir}/${CASES_DIR} was made while the case was added; nothing written, ask again`
						: `${dir}/${caseFile(name)} cannot be written (${code}); nothing written`,
				);
			}
			if (outcome !== "") {
				try {
					writeNew(place.outcome, `${outcome}\n`);
				} catch (error) {
					undo(true);
					const code = codeOf(error);
					return refused(
						409,
						`${dir}/${outcomeFile(name)} ${code === "EEXIST" ? "is there already" : `cannot be written (${code})`}: the history written is removed, no half case`,
					);
				}
			}
			start.told();
			const line = `added ${caseFile(name)}${outcome === "" ? "" : " and its outcome"} to ${e.name}; nothing committed`;
			start.said(line);
			return { status: 200, line };
		},
	};
}
