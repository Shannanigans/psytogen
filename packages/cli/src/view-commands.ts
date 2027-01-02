import { join } from "node:path";
import { unstorable } from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { type Answered, failedAs, readAs } from "@psytogen/observatory/model";
import { type Child, CLI, type Ran, sharedRuns, startChild } from "./child.js";
import type { FlowMigrated } from "./migrate.js";
import type { Progress } from "./progress.js";
import type { RefoldData } from "./refold.js";
import type { RepriceAnswer } from "./reprice.js";
import { agentTypeNamed, type ResumedRun } from "./resume.js";
import { firstLine, firstLineOf, redact } from "./text.js";
import {
	type Act,
	type ActAnswer,
	type ActName,
	type Caller,
	fieldsOf,
	LINE_BREAK,
	reasonRefused,
} from "./view-acts.js";
import { givenIn, readOnly } from "./view-running.js";
import type { Read, ReadAnswer } from "./view-server.js";

export const COMMAND_MS = 240_000;

const OUTPUT_MOST = 64 * 1024 * 1024;

export const LISTED_MOST = 100;

const TOLD_EVERY = 500;

const LISTS: ReadonlySet<string> = new Set([
	"migrated",
	"refused",
	"resumed",
	"rows",
]);

export type Counts = { readonly count: number; readonly refused: number };

export type CommandRead = {
	readonly code: 0 | 1;
	readonly data: unknown;
} & Partial<Counts>;

type Given = Readonly<Record<string, string | undefined>>;

type Bulk = Exclude<
	ActName,
	"end" | "resume" | "run" | "accept" | "case" | "stop"
>;

type Counted = {
	readonly takes: readonly string[];
	readonly argv: (given: Given) => readonly string[];
	readonly counts: (data: unknown) => Counts;
};

const sum = (
	flows: readonly FlowMigrated[],
	of: (flow: FlowMigrated) => number,
) => flows.reduce((total, flow) => total + of(flow), 0);

const chosen = (given: Given, names: readonly string[]): string[] =>
	names.flatMap((name) =>
		given[name] === undefined ? [] : [`--${name}=${given[name]}`],
	);

const CALLS = ["since", "until", "model", "adapter"];

const DRY: Readonly<Record<Exclude<Bulk, "resumeHeld">, Counted>> = {
	migrate: {
		takes: ["target"],
		argv: ({ target = "" }) => ["migrate", target],
		counts: (data) => {
			const { flows } = data as { flows: readonly FlowMigrated[] };
			return {
				count: sum(flows, ({ migrated }) => migrated.length),
				refused: sum(flows, ({ refused }) => refused.length),
			};
		},
	},
	reprice: {
		takes: CALLS,
		argv: (given) => ["reprice", ...chosen(given, CALLS)],
		counts: (data) => {
			const { applied, moved, corrected, priceless } = data as RepriceAnswer & {
				readonly applied: boolean;
			};
			return { count: applied ? corrected : moved, refused: priceless };
		},
	},
	refold: {
		takes: [],
		argv: () => ["refold"],
		counts: (data) => {
			const { wrong, correctable, costs } = data as RefoldData;
			return {
				count: correctable + costs.wrong,
				refused: wrong - correctable,
			};
		},
	},
};

const resumedCounts = (data: unknown): Counts => {
	const { resumed, refused } = data as ResumedRun;
	return { count: resumed.length, refused: refused.length };
};

const askedRefused = (name: keyof typeof DRY, given: Given) =>
	name === "migrate" && given.target === undefined
		? "migrate takes target, a flow's name or an instance's id"
		: DRY[name].takes.flatMap((key) => {
				const value = given[key];
				return value !== undefined &&
					(value === "" ||
						value.startsWith("-") ||
						LINE_BREAK.test(value) ||
						unstorable(value) !== undefined)
					? [`${key} takes a word: not empty, one line, not beginning with -`]
					: [];
			})[0];

const answerIn = (out: string): unknown => {
	const lines = out.split("\n");
	const from = lines.lastIndexOf("{");
	const to = lines.indexOf("}", from);
	return from === -1 || to === -1
		? undefined
		: JSON.parse(lines.slice(from, to + 1).join("\n"));
};

const fewOf = (data: unknown): unknown =>
	JSON.parse(JSON.stringify(data), (key, value: unknown) =>
		LISTS.has(key) && Array.isArray(value)
			? value.slice(0, LISTED_MOST)
			: value,
	);

export type CommandsStart = {
	readonly root: string;
	readonly manifest: () => Manifest;
	readonly url: string | undefined;
	readonly held: (flow: string) => Promise<number | string>;
	readonly said: (line: string) => void;
	readonly told: () => void;
	readonly start?: typeof startChild;
};

export type ActingState =
	| "counting"
	| "writing"
	| "stopping"
	| "ended"
	| "refused"
	| "failed"
	| "stopped";

export type Acting = {
	readonly act: Bulk;
	readonly words: string;
	readonly by: string | null;
	readonly began: string;
	readonly shown: number;
	readonly state: ActingState;
	readonly done: number;
	readonly refused: number;
	readonly line: string | null;
	readonly data: unknown;
};

export type Commands = {
	readonly reads: Readonly<Record<string, Read>>;
	readonly acts: Readonly<Partial<Record<Bulk, Act>>>;
	readonly stopAct: (act: string) => ActAnswer;
	readonly close: () => Promise<void>;
};

export function commandsOf(start: CommandsStart): Commands {
	const { url } = start;
	const begin = (
		argv: readonly string[],
		how: {
			readonly writes: boolean;
			readonly told?: (progress: Progress) => void;
		},
	): Child =>
		(start.start ?? startChild)({
			argv: [CLI, ...argv, "--format=json"],
			cwd: join(start.root, start.manifest().service.path),
			...(url === undefined
				? {}
				: { env: { DATABASE_URL: how.writes ? url : readOnly(url) } }),
			...(how.writes ? {} : { ms: COMMAND_MS }),
			...(how.told === undefined ? {} : { told: how.told }),
			most: OUTPUT_MOST,
		});
	const lineOf = (command: string, ran: Ran): string => {
		const lines = ran.err.split("\n").filter((line) => line.trim() !== "");
		const line =
			lines.findLast((each) => each.startsWith("psytogen: ")) ??
			lines.at(-1) ??
			`${command} stopped without a word, exit ${ran.code ?? "none"}`;
		const said = firstLine(line).replace(/^psytogen: /, "");
		return url === undefined
			? said
			: redact(said.split(readOnly(url)).join("<DATABASE_URL>"), url);
	};
	const readIn = (
		command: string,
		ran: Ran,
	): Answered<{ readonly code: 0 | 1; readonly data: unknown }> => {
		if (ran.failed !== undefined)
			return failedAs(`${command} could not be run: ${firstLine(ran.failed)}`);
		if (ran.cut === "time")
			return failedAs(
				`${command} ran past ${COMMAND_MS / 1000} s and was stopped; next: run psytogen ${command} in a shell`,
			);
		if (ran.cut === "size")
			return failedAs(
				`${command} wrote more than 64 MiB and was stopped; next: run psytogen ${command} in a shell`,
			);
		if (ran.code !== 0 && ran.code !== 1)
			return failedAs(
				ran.cut === "stop" ? `${command} was stopped` : lineOf(command, ran),
			);
		let data: unknown;
		try {
			data = answerIn(ran.out);
		} catch {}
		return data === undefined
			? failedAs(
					ran.code === 0
						? `${command} answered nothing that can be read`
						: lineOf(command, ran),
				)
			: readAs({ code: ran.code, data });
	};
	const shared = sharedRuns<ReadAnswer>();
	const asRead =
		(
			name: string,
			takes: readonly string[],
			argv: (given: Given) => readonly string[] | string,
			counts?: Counted["counts"],
		): Read =>
		async (rest, query) => {
			if (rest.length > 0) return undefined;
			const asked = givenIn(name, query, takes);
			if (typeof asked === "string") return { kind: "refused", text: asked };
			const words = argv(Object.fromEntries(asked));
			if (typeof words === "string") return { kind: "refused", text: words };
			return shared(words.join("\0"), async () => {
				const read = readIn(name, await begin(words, { writes: false }).ended);
				const answer: Answered<CommandRead> =
					read.state === "failed"
						? read
						: readAs({
								...read.read,
								...counts?.(read.read.data),
								data: fewOf(read.read.data),
							});
				return { kind: "json", text: JSON.stringify(answer) };
			});
		};
	const dryRead = (name: keyof typeof DRY): Read =>
		asRead(
			name,
			DRY[name].takes,
			(given) => askedRefused(name, given) ?? DRY[name].argv(given),
			DRY[name].counts,
		);

	let last: Acting | undefined;
	let stop: (() => void) | undefined;
	let over: Promise<void> = Promise.resolve();
	let gathered: ReturnType<typeof setTimeout> | undefined;
	const tell = () => {
		clearTimeout(gathered);
		gathered = undefined;
		start.told();
	};
	const moved = (to: Partial<Acting>, now = true) => {
		if (last === undefined) return;
		last = { ...last, ...to };
		if (now) tell();
		else gathered ??= setTimeout(tell, TOLD_EVERY);
	};

	const halt = () => {
		if (stop === undefined) return;
		moved({ state: "stopping" });
		stop();
	};

	type Work = {
		readonly words: string;
		readonly shown: number;
		readonly count: (held: (child: Child) => Child) => Promise<number | string>;
		readonly argv: readonly string[];
		readonly counts: Counted["counts"];
		readonly tells: boolean;
	};

	const carried = async (act: Bulk, work: Work, by: string | null) => {
		const { words, shown } = work;
		const stopping = () => last?.state === "stopping";
		let child: Child | undefined;
		stop = () => child?.stop();
		const held = (started: Child): Child => {
			child = started;
			return started;
		};
		const end = (state: ActingState, line: string, more?: Partial<Acting>) => {
			stop = undefined;
			moved({ ...more, state, line });
			start.said(by === null ? line : `${line}, asked by ${by}`);
		};
		const count = await work.count(held);
		if (stopping())
			return end("stopped", `${words} was stopped; nothing written`);
		if (typeof count === "string")
			return end("failed", `${count}; nothing written`);
		if (count > shown || count === 0)
			return end(
				"refused",
				count === 0
					? `${words} finds nothing to write now; read it again`
					: `${words} would touch ${count} now, more than the ${shown} the page showed; nothing written, read it again`,
			);
		moved({ state: "writing" });
		const ran = await held(
			begin(work.argv, {
				writes: true,
				told: ({ done, refused }) => {
					if (last !== undefined)
						moved(
							{ done: last.done + done, refused: last.refused + refused },
							false,
						);
				},
			}),
		).ended;
		const read = readIn(act, ran);
		if (read.state === "failed") {
			const wrote = work.tells
				? `${last?.done ?? 0} done and ${last?.refused ?? 0} refused before it, as last told`
				: "what it wrote before stays, not counted";
			return ran.cut === "stop"
				? end("stopped", `${words} was stopped; ${wrote}`)
				: end("failed", `${read.line}; ${wrote}`);
		}
		const { data } = read.read;
		const counted = work.counts(data);
		const { stopped } = data as { readonly stopped?: string };
		const halted =
			stopped ??
			(data as { readonly flows?: readonly FlowMigrated[] }).flows?.find(
				(flow) => flow.stopped !== undefined,
			)?.stopped;
		const line = `${words}: ${counted.count} done, ${counted.refused} refused${halted === undefined ? "" : `; stopped, the rest not read: ${halted}`}`;
		return end(halted === undefined ? "ended" : "failed", line, {
			done: counted.count,
			refused: counted.refused,
			data: fewOf(data),
		});
	};

	const act =
		(
			name: Bulk,
			workOf: (given: Given, shown: number, caller: Caller) => Work | string,
		): Act =>
		async (text, caller) => {
			const read = fieldsOf(name, text);
			if (typeof read === "string") return { status: 400, line: read };
			const { shown = "", ...given } = read;
			if (!/^(?:0|[1-9][0-9]{0,14})$/.test(shown))
				return {
					status: 400,
					line: `${name} takes shown, how many the page showed it would touch`,
				};
			const work = workOf(given, Number(shown), caller);
			if (typeof work === "string") return { status: 400, line: work };
			const by = caller.by ?? null;
			last = {
				act: name,
				words: work.words,
				by,
				began: new Date().toISOString(),
				shown: work.shown,
				state: "counting",
				done: 0,
				refused: 0,
				line: null,
				data: null,
			};
			tell();
			over = carried(name, work, by).catch((error: unknown) => {
				stop = undefined;
				moved({
					state: "failed",
					line: `${work.words}: ${firstLineOf(error)}`,
				});
			});
			return { status: 202, line: `${work.words} has begun`, over };
		};

	const dryCount =
		(name: keyof typeof DRY, given: Given) =>
		async (held: (child: Child) => Child): Promise<number | string> => {
			const child = held(begin(DRY[name].argv(given), { writes: false }));
			const read = readIn(name, await child.ended);
			return read.state === "failed"
				? read.line
				: DRY[name].counts(read.read.data).count;
		};

	const bulk = (
		name: keyof typeof DRY,
		how: {
			readonly words: (given: Given) => string;
			readonly argv: (given: Given, caller: Caller) => readonly string[];
			readonly refused?: (given: Given) => string | undefined;
			readonly tells: boolean;
		},
	): Act =>
		act(name, (given, shown, caller) => {
			const refused = how.refused?.(given) ?? askedRefused(name, given);
			return (
				refused ?? {
					words: how.words(given),
					shown,
					count: dryCount(name, given),
					argv: [...DRY[name].argv(given), ...how.argv(given, caller)],
					counts: DRY[name].counts,
					tells: how.tells,
				}
			);
		});

	const byOf = ({ by }: Caller) => (by === undefined ? [] : [`--by=${by}`]);

	return {
		reads: {
			versions: asRead("versions", [], () => ["versions", "."]),
			plan: asRead("plan", [], () => ["plan", "."]),
			drift: asRead("drift", [], () => ["drift", "."]),
			migrate: dryRead("migrate"),
			reprice: dryRead("reprice"),
			refold: dryRead("refold"),
			acting: async (rest) =>
				rest.length > 0
					? undefined
					: { kind: "json", text: JSON.stringify(last ?? null) },
		},
		acts:
			url === undefined
				? {}
				: {
						resumeHeld: act(
							"resumeHeld",
							({ agentType = "" }, shown, caller) =>
								agentTypeNamed(start.manifest(), agentType)
									? {
											words: `resume ${agentType}`,
											shown,
											count: () => start.held(agentType),
											argv: ["resume", agentType, ...byOf(caller)],
											counts: resumedCounts,
											tells: true,
										}
									: "resumeHeld takes agentType, one the map reads as <Module>.<agent type>",
						),
						migrate: bulk("migrate", {
							words: ({ target }) => `migrate ${target}`,
							argv: (_, caller) => ["--apply", ...byOf(caller)],
							tells: true,
						}),
						reprice: bulk("reprice", {
							words: () => "reprice",
							argv: ({ reason }, caller) => [
								"--apply",
								`--reason=${reason}`,
								...byOf(caller),
							],
							refused: ({ reason = "" }) =>
								reasonRefused("reprice", reason, "corrected"),
							tells: true,
						}),
						refold: bulk("refold", {
							words: () => "refold",
							argv: () => ["--apply"],
							tells: false,
						}),
					},
		stopAct: (name) => {
			if (last === undefined || last.act !== name || stop === undefined)
				return { status: 409, line: `no ${name} is going from this page` };
			if (last.state === "stopping")
				return { status: 409, line: `${last.words} is already stopping` };
			const { words } = last;
			halt();
			const line = `stopping ${words}: SIGTERM sent to the command it runs`;
			start.said(line);
			return { status: 200, line };
		},
		close: () => {
			halt();
			return over;
		},
	};
}
