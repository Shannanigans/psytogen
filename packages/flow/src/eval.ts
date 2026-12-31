import {
	closeSync,
	existsSync,
	linkSync,
	lstatSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Context, Data, Effect, Schema } from "effect";
import { missingIn } from "./condition.js";
import { configOf } from "./config.js";
import { MESSAGE_WAIT } from "./constants.js";
import { costed, standingCosts } from "./cost.js";
import { describeFailure } from "./describe.js";
import { calledAt as callInstant, PricedAt, provideCaller } from "./door.js";
import { erasureOf } from "./erased.js";
import type { Flow, StepCost } from "./flow.js";
import {
	FlowFailed,
	GivenGrants,
	GivenRole,
	type InputRefused,
	listingOf,
	messageFact,
	roleRecorded,
	runFlow,
	type Start,
	signal,
	startedCut,
	startedFrom,
	startOf,
	takenBounds,
	type VersionDiffers,
	Waiting,
} from "./flow.js";
import {
	type BadFlowId,
	childOf,
	forkedFrom,
	inboxOf,
	MOST_REQUEST_ID_BYTES,
	partyIn,
	requestAt,
	requestName,
	userOf,
	userParty,
} from "./id.js";
import { rowOf } from "./instances.js";
import { isPast, type JournalFact, journalFact } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { answerRequest } from "./messages.js";
import {
	boundedWords,
	type FileRead,
	type FileStore,
	type Model,
	type ModelAnswer,
	SHA256_HEX,
	type Usage,
} from "./model.js";
import { callCost, priceOf, type Rates } from "./rate.js";
import {
	ANSWERABLE,
	REQUEST_MOVES,
	REQUEST_WAIT,
	type Request,
	type RequestCall,
	type RequestOpened,
	requestIdsOf,
	requestOf,
	standingRequests,
} from "./request.js";
import { answeredBySignal, roleIn } from "./rule.js";
import { MOST_SEQ } from "./schema.js";
import { POSITION_SEPARATOR } from "./separators.js";
import { runService, service } from "./service.js";
import { isCarried, laid, snapshotIn } from "./snapshot.js";
import type { Fact, PostgresStore, Store } from "./store.js";
import {
	ceilings,
	postgresStore,
	StaleWrite,
	StoreError,
	stepEntities,
	stepReads,
	visible,
} from "./store.js";
import type { Spend } from "./tool.js";
import { costOfSteps } from "./tool.js";

export interface History {
	readonly id: string;
	readonly by?: string;
	readonly facts: ReadonlyArray<Fact>;
	readonly next?: string;
}

const namedIn = (
	id: string,
	steps: ReadonlyArray<Pick<Fact, "kind" | "payload">>,
): Array<string> =>
	[...new Set([...stepEntities(steps), ...stepReads(steps)])].filter(
		(entity) => entity !== id,
	);

export const recordHistory = (
	store: Store,
	id: string,
): Effect.Effect<History, StoreError> =>
	recordHistoryWithin(store, id, Number.POSITIVE_INFINITY) as Effect.Effect<
		History,
		StoreError
	>;

export const recordHistoryWithin = (
	store: Store,
	id: string,
	most: number,
): Effect.Effect<History | undefined, StoreError> =>
	Effect.gen(function* () {
		let held = 0;
		const within = (entity: string) =>
			most === Number.POSITIVE_INFINITY
				? Effect.succeed(true)
				: Effect.map(store.highest(entity), (n) => {
						held += n;
						return held <= most;
					});
		if (!(yield* within(id))) return undefined;
		const own = yield* store.load(id);
		const facts: Array<Fact> = [...own];
		for (const entity of namedIn(id, own)) {
			if (!(yield* within(entity))) return undefined;
			facts.push(...(yield* store.load(entity)));
		}
		return { id, facts };
	});

type FactAt = Pick<Fact, "entityId" | "seq">;

const cursorText = ({ entityId, seq }: FactAt): string => `${seq}:${entityId}`;

const CURSOR = /^([1-9][0-9]{0,9}):([\s\S]+)$/;

const cursorAt = (text: string): FactAt | undefined => {
	const [, seq, entityId] = CURSOR.exec(text) ?? [];
	return seq === undefined ||
		entityId === undefined ||
		Number(seq) > MOST_SEQ ||
		Buffer.byteLength(entityId) > MOST_REQUEST_ID_BYTES
		? undefined
		: { seq: Number(seq), entityId };
};

const factText = (fact: Fact): string =>
	`\t\t${JSON.stringify(
		{
			entityId: fact.entityId,
			seq: fact.seq,
			kind: fact.kind,
			payload: fact.payload,
			recordedAt: fact.recordedAt.toISOString(),
			...(fact.version === 1 ? {} : { version: fact.version }),
			...(fact.erased === undefined
				? {}
				: { erased: fact.erased.toISOString() }),
		},
		null,
		"\t",
	).replaceAll("\n", "\n\t\t")}`;

const historyParts = (id: string, by: string | undefined) => {
	let any = false;
	return {
		head: `{\n\t"id": ${JSON.stringify(id)},\n${by === undefined ? "" : `\t"by": ${JSON.stringify(by)},\n`}\t"facts": [`,
		facts: (facts: ReadonlyArray<Fact>): string =>
			facts
				.map((fact) => {
					const part = `${any ? ",\n" : "\n"}${factText(fact)}`;
					any = true;
					return part;
				})
				.join(""),
		end: (next: string | undefined): string =>
			`${any ? "\n\t]" : "]"}${next === undefined ? "" : `,\n\t"next": ${JSON.stringify(next)}`}\n}\n`,
	};
};

export const historyText = (history: History): string => {
	const parts = historyParts(history.id, history.by);
	return `${parts.head}${parts.facts(history.facts)}${parts.end(history.next)}`;
};

export const erasedHistory = (
	facts: ReadonlyArray<Fact>,
): string | undefined => {
	const fact = facts.find((each) => erasureOf(each) !== undefined);
	if (fact === undefined) return undefined;
	const own = facts.filter(({ entityId }) => entityId === fact.entityId);
	return `holds ${fact.kind} at ${fact.seq} of ${fact.entityId}, ${erasureOf(fact, own)?.words}: no eval runs on what is left`;
};

export class ErasedHistory extends Error {
	constructor(
		where: string,
		readonly why: string,
	) {
		super(
			`${where} ${why}; next: take the case out of the eval, or write it from an instance not erased`,
		);
	}
}

const refuseErased = (where: string, facts: ReadonlyArray<Fact>): void => {
	const why = erasedHistory(facts);
	if (why !== undefined) throw new ErasedHistory(where, why);
};

const parseHistory = (path: string, text: string): History => {
	const broken = (why: string) =>
		new Error(
			`historyAt: ${path} is not a history (${why}); next: mend it, or write it again`,
		);
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		throw broken(String(error));
	}
	const { id, by, facts, next } = (raw ?? {}) as {
		id?: unknown;
		by?: unknown;
		facts?: unknown;
		next?: unknown;
	};
	if (typeof id !== "string" || !Array.isArray(facts)) {
		throw broken("no id or no facts");
	}
	if (by !== undefined && typeof by !== "string") {
		throw broken("by is not the party id of the person who recorded it");
	}
	if (next !== undefined) {
		throw broken(
			"it is one page of a history, its next naming the page after; psytogen history --out writes the history whole",
		);
	}
	const history = {
		id,
		...(by === undefined ? {} : { by }),
		facts: facts.map((fact: unknown): Fact => {
			const f = (fact ?? {}) as Partial<Record<keyof Fact, unknown>>;
			const at = new Date(String(f.recordedAt));
			if (
				typeof f.entityId !== "string" ||
				typeof f.seq !== "number" ||
				typeof f.kind !== "string" ||
				typeof f.payload !== "object" ||
				f.payload === null ||
				Number.isNaN(at.getTime()) ||
				(f.erased !== undefined &&
					Number.isNaN(new Date(String(f.erased)).getTime())) ||
				(f.version !== undefined &&
					(!Number.isInteger(f.version) || Number(f.version) < 1))
			) {
				throw broken(
					"a fact is not { entityId, seq, kind, payload, recordedAt, version?, erased? }, version a whole number of at least 1",
				);
			}
			return {
				entityId: f.entityId,
				seq: f.seq,
				kind: f.kind,
				payload: f.payload as Fact["payload"],
				recordedAt: at,
				version: f.version === undefined ? 1 : Number(f.version),
				...(f.erased === undefined
					? {}
					: { erased: new Date(String(f.erased)) }),
			};
		}),
	};
	refuseErased(`historyAt: ${path}`, history.facts);
	return history;
};

export const historyAt = <E>(
	path: string,
	record: () => Effect.Effect<History, E>,
): Effect.Effect<History, E> =>
	Effect.suspend(() => {
		if (existsSync(path)) {
			return Effect.sync(() => parseHistory(path, readFileSync(path, "utf8")));
		}
		return Effect.tap(record(), (history) =>
			Effect.sync(() => {
				refuseErased(`historyAt: ${history.id}`, history.facts);
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, historyText(history));
			}),
		);
	});

const stepsNamed = (
	store: PostgresStore,
	id: string,
): Effect.Effect<ReadonlyArray<string>, StoreError> =>
	store.sql<{
		readonly entities: unknown;
		readonly reads: unknown;
	}>`SELECT payload -> 'entities' AS entities, payload -> 'reads' AS reads FROM facts
		WHERE kind = 'step_completed'::text AND entity_id = ${id}::text ORDER BY seq`.pipe(
		Effect.map((rows) =>
			namedIn(
				id,
				rows.map(({ entities, reads }) => ({
					kind: "step_completed",
					payload: { type: "step_completed", entities, reads },
				})),
			),
		),
		Effect.mapError((cause) => new StoreError({ cause })),
	);

const historyPage = (
	store: PostgresStore,
	{
		id,
		after,
		limit,
		listed,
	}: {
		readonly id: string;
		readonly after: FactAt | undefined;
		readonly limit: number;
		readonly listed: Effect.Effect<ReadonlyArray<string>, StoreError>;
	},
): Effect.Effect<
	{ readonly facts: ReadonlyArray<Fact>; readonly next?: FactAt } | "elsewhere",
	StoreError
> =>
	Effect.gen(function* () {
		let entity = after?.entityId ?? id;
		let at = entity === id ? 0 : (yield* listed).indexOf(entity);
		let seq = after?.seq ?? 0;
		if (at === -1 || seq > (yield* store.highest(entity))) return "elsewhere";
		const want = limit + 1;
		const facts: Array<Fact> = [];
		for (;;) {
			const top = yield* store.highest(entity);
			while (seq < top && facts.length < want) {
				const upTo = Math.min(top, seq + want - facts.length);
				facts.push(...(yield* store.load(entity, { after: seq, upTo })));
				seq = upTo;
			}
			if (facts.length >= want) break;
			const all = yield* listed;
			at += 1;
			const following = all[at];
			if (following === undefined) break;
			entity = following;
			seq = 0;
		}
		const last = facts[limit - 1];
		return facts.length > limit && last !== undefined
			? {
					facts: facts.slice(0, limit),
					next: { entityId: last.entityId, seq: last.seq },
				}
			: { facts };
	});

export type HistoryRead = {
	readonly by?: string | undefined;
	readonly limit: number;
} & (
	| { readonly from?: string | undefined; readonly whole?: false }
	| { readonly from?: undefined; readonly whole: true }
);

export const readHistory = (
	databaseUrl: string,
	flowId: string,
	read: HistoryRead,
	write?: (part: string) => void | Promise<void>,
): Promise<string | { readonly refused: string } | undefined> =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(databaseUrl);
				return yield* store.sql.withTransaction(
					Effect.gen(function* () {
						yield* store.sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`;
						const [first] = yield* store.load(flowId, { upTo: 1 });
						if (first?.kind !== "flow_started") return undefined;
						const refused = {
							refused: `--from names no fact of ${flowId}'s history; next: give the next a page of it printed, or no --from for its first page`,
						};
						let after =
							read.from === undefined ? undefined : cursorAt(read.from);
						if (read.from !== undefined && after === undefined) return refused;
						let entities: ReadonlyArray<string> | undefined;
						const listed = Effect.suspend(() =>
							entities === undefined
								? Effect.map(stepsNamed(store, flowId), (named) => {
										entities = [flowId, ...named];
										return entities;
									})
								: Effect.succeed(entities),
						);
						let text = "";
						const emit = (part: string) =>
							write === undefined
								? Effect.sync(() => {
										text += part;
									})
								: Effect.tryPromise({
										try: async () => write(part),
										catch: (cause) => cause,
									});
						const parts = historyParts(flowId, read.by);
						let head = parts.head;
						for (;;) {
							const page = yield* historyPage(store, {
								id: flowId,
								after,
								limit: read.limit,
								listed,
							});
							if (page === "elsewhere") return refused;
							yield* emit(`${head}${parts.facts(page.facts)}`);
							head = "";
							if (page.next === undefined || read.whole !== true) {
								yield* emit(
									parts.end(
										page.next === undefined ? undefined : cursorText(page.next),
									),
								);
								return text;
							}
							after = page.next;
						}
					}),
				);
			}),
		).pipe(Effect.mapError((error) => new Error(describeFailure(error)))),
	);

export interface WaitAsked {
	readonly name: string;
	readonly kind: "signal" | "guard" | "request";
	readonly reason?: string;
	readonly call?: RequestCall;
	readonly outcome?: string;
}

export type PersonIs =
	| { readonly model: true; readonly sight: "informed" | "blind" }
	| { readonly model: false };

const SCRIPT: PersonIs = { model: false };

export type Person<E = never> = ((
	wait: WaitAsked,
	journal: ReadonlyArray<JournalFact>,
) => Effect.Effect<unknown, E>) & { readonly is?: PersonIs };

export const scriptedPerson =
	(answers: Readonly<Record<string, unknown>>): Person =>
	(wait) =>
		Object.hasOwn(answers, wait.name)
			? Effect.succeed(answers[wait.name])
			: Effect.die(
					new Error(`scriptedPerson: no answer for the wait ${wait.name}`),
				);

export class Unreadable extends Data.TaggedError("Unreadable")<{
	readonly who: "person" | "judge";
	readonly text: string;
}> {
	override get message(): string {
		return `the eval's ${this.who} answered what does not read as the JSON asked of it: ${boundedWords(JSON.stringify(this.text))}; next: evaluate again, or give the ${this.who} a model that answers in that JSON`;
	}
}

const Calls = Context.Reference<Array<Usage> | undefined>(
	"@psytogen/flow/EvalCalls",
	{ defaultValue: () => undefined },
);

export const countCall = (usage: Usage): Effect.Effect<void> =>
	Effect.map(Calls, (calls) => {
		calls?.push(usage);
	});

const counted = <E>(model: Model<E>, text: string) =>
	Effect.gen(function* () {
		const answer = yield* model.call({
			messages: [{ role: "user", text }],
			tools: [],
		});
		yield* countCall(answer.usage);
		return answer;
	});

const shown = (facts: ReadonlyArray<JournalFact>): string =>
	JSON.stringify(
		facts.map(({ seq, kind, payload }) => ({ seq, kind, payload })),
	);

const DROPPED = new Set(["worker", "until", "signal", "from", "above"]);

const withoutPrice = ({ at, bound, ...cost }: StepCost) => cost;

const withoutDropped = (payload: unknown): unknown =>
	Object.fromEntries(
		Object.entries(payload as object).flatMap(([key, value]) =>
			DROPPED.has(key)
				? []
				: [[key, key === "cost" ? withoutPrice(value) : value]],
		),
	);

const compared = (facts: ReadonlyArray<JournalFact>): string =>
	JSON.stringify(
		facts.map(({ seq, kind, payload }) => ({
			seq,
			kind,
			payload: withoutDropped(payload),
		})),
	);

const textOf = (answer: ModelAnswer): string =>
	"text" in answer
		? answer.text
		: JSON.stringify(
				"tool" in answer ? { tool: answer.tool } : { tools: answer.tools },
			);

const jsonIn = (text: string): unknown =>
	JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));

export const modelPerson = <E>(
	model: Model<E>,
	role: string,
	sight: "informed" | "blind",
): Person<E | Unreadable> =>
	Object.assign(
		(wait: WaitAsked, journal: ReadonlyArray<JournalFact>) =>
			Effect.gen(function* () {
				const wants =
					sight === "informed" && wait.outcome !== undefined
						? `\n\nThe outcome you want: ${wait.outcome}`
						: "";
				const answer = yield* counted(
					model,
					wait.kind === "request"
						? `${role}\n\nThe flow asks you for the call ${JSON.stringify(wait.call ?? null)}${wait.reason === undefined ? "" : ` (${wait.reason})`}. Its journal so far: ${shown(journal)}${wants}\n\nAnswer only with JSON: {"granted": true} or {"granted": false, "reason": "<why not>"}.`
						: `${role}\n\nThe flow waits for ${wait.kind} "${wait.name}"${wait.reason === undefined ? "" : ` (${wait.reason})`}. Its journal so far: ${shown(journal)}${wants}\n\nAnswer only with the payload to send, as JSON.`,
				);
				const text = textOf(answer);
				if (!("text" in answer)) {
					return yield* Effect.fail(new Unreadable({ who: "person", text }));
				}
				try {
					return jsonIn(text);
				} catch {
					return yield* Effect.fail(new Unreadable({ who: "person", text }));
				}
			}),
		{ is: { model: true, sight } as const },
	);

export interface Differing {
	readonly seq: number;
	readonly recorded: string | null;
	readonly replayed: string | null;
}

export interface JudgeCell {
	readonly flow: string;
	readonly case: string;
	readonly outcome?: string;
	readonly change: string;
	readonly cutAt: number;
	readonly recorded: ReadonlyArray<JournalFact>;
	readonly replayed: ReadonlyArray<JournalFact>;
	readonly differing: ReadonlyArray<Differing>;
}

export interface Verdict {
	readonly score: number;
	readonly reason: string;
}

export type Judge<E = never> = (graded: JudgeCell) => Effect.Effect<Verdict, E>;

export const modelJudge =
	<E>(model: Model<E>, rubric: string): Judge<E | Unreadable> =>
	(graded) =>
		Effect.gen(function* () {
			const answer = yield* counted(
				model,
				`${rubric}\n\nThe flow ${graded.flow}, cut at seq ${graded.cutAt}. As recorded after the cut: ${compared(graded.recorded)}\n\nRun again under the change "${graded.change}": ${compared(graded.replayed)}\n\nThe facts that differ: ${JSON.stringify(graded.differing)}${graded.outcome === undefined ? "" : `\n\nThe outcome the case wants, which the score rates the run under the change against: ${graded.outcome}`}\n\nAnswer only with JSON: {"score": <a number from 0 to 1>, "reason": "<one sentence>"}`,
			);
			const text = textOf(answer);
			let parsed: unknown;
			try {
				parsed = jsonIn(text);
			} catch {
				return yield* Effect.fail(new Unreadable({ who: "judge", text }));
			}
			const { score, reason } = (parsed ?? {}) as {
				score?: unknown;
				reason?: unknown;
			};
			if (
				typeof score !== "number" ||
				!Number.isFinite(score) ||
				score < 0 ||
				score > 1 ||
				typeof reason !== "string" ||
				reason === ""
			) {
				return yield* Effect.fail(new Unreadable({ who: "judge", text }));
			}
			return { score, reason };
		});

export class CheaperModel extends Data.TaggedError("CheaperModel")<{
	readonly step: string;
	readonly recorded: string;
	readonly candidate: string;
	readonly recordedCredits: number;
	readonly candidateCredits: number;
	readonly message: string;
}> {}

export class UnpricedModel extends Data.TaggedError("UnpricedModel")<{
	readonly model: string;
	readonly message: string;
}> {}

interface CostOf {
	readonly model: string;
	readonly input: number;
	readonly output: number;
	readonly cached?: number;
	readonly at?: string;
}

const costOf = (fact: JournalFact): CostOf | undefined =>
	fact.kind === "step_completed"
		? (fact.payload.cost as CostOf | undefined)
		: undefined;

/** Not zeros, so that the rates still compare. */
const NOTHING_USED = { input: 1, output: 1 };

const runOf = (step: string): string => {
	const at = step.lastIndexOf(POSITION_SEPARATOR);
	return at >= 0 && /^\d+$/.test(step.slice(at + POSITION_SEPARATOR.length))
		? step.slice(0, at)
		: step;
};

const swapCheck = (
	recorded: ReadonlyArray<JournalFact>,
	replayed: ReadonlyArray<JournalFact>,
	table: Rates | undefined,
): Effect.Effect<void, CheaperModel | UnpricedModel> =>
	Effect.gen(function* () {
		const costed = recorded.filter((fact) => costOf(fact) !== undefined);
		for (const fact of replayed) {
			const candidate = costOf(fact);
			if (candidate === undefined) continue;
			const step = String(fact.payload.step);
			const twin = costed.find((each) => each.payload.step === step);
			const runs = costed.filter(
				(each) => runOf(String(each.payload.step)) === runOf(step),
			);
			for (const against of twin !== undefined
				? [twin]
				: runs.length > 0
					? runs
					: costed) {
				const was = costOf(against) as CostOf;
				if (was.model === candidate.model) continue;
				const priced: Array<number> = [];
				const usage = was.input === 0 && was.output === 0 ? NOTHING_USED : was;
				const at = new Date(was.at ?? against.at);
				for (const model of [was.model, candidate.model]) {
					const rate = table?.[model];
					const credits =
						rate === undefined ? undefined : priceOf(usage, rate, at);
					if (credits === undefined) {
						return yield* Effect.fail(
							new UnpricedModel({
								model,
								message: `${model} is not in the rate table, so ${candidate.model} cannot be shown not cheaper than the recorded ${was.model}; next: add it to the rates`,
							}),
						);
					}
					priced.push(credits);
				}
				const [recordedCredits, candidateCredits] = priced as [number, number];
				if (candidateCredits < recordedCredits) {
					const missing = missingIn(against.payload.cost);
					const unreported =
						missing.length === 0
							? ""
							: `, its ${missing.join(" and ")} ${missing.length === 1 ? "count" : "counts"} not reported and priced as 0, as its cost was recorded`;
					return yield* Effect.fail(
						new CheaperModel({
							step,
							recorded: was.model,
							candidate: candidate.model,
							recordedCredits,
							candidateCredits,
							message: `step ${step} ran on ${candidate.model}, cheaper than the recorded ${was.model} (${candidateCredits} < ${recordedCredits} credits at the recorded usage${unreported}); next: run the eval on ${was.model} or a model that costs no less`,
						}),
					);
				}
			}
		}
	});

export interface EvalPoint {
	readonly name: string;
	readonly after?: string | undefined;
	readonly until?: string | undefined;
	readonly person?: ReadonlyArray<string> | undefined;
}

export type EvalPoints = Readonly<
	Record<
		string,
		{
			readonly after?: string;
			readonly until?: string;
			readonly person?: ReadonlyArray<string>;
		}
	>
>;

export type EvalChanges<F> = { readonly none: () => F } & Readonly<
	Record<string, () => F | ChangedFlow<F>>
>;

export interface ChangedFlow<F> {
	readonly flow: F;
	readonly cut?: ReadonlyArray<string> | undefined;
}

export interface EvalPass {
	readonly score?: number | undefined;
	readonly differing?: number | undefined;
}

export const DEFAULT_PASS: EvalPass = { differing: 0 };

export interface EvalResult {
	readonly case: string;
	readonly point: string;
	readonly change: string;
	readonly cutAt: number;
	readonly until?: number;
	readonly verdict: "pass" | "fail";
	readonly by?: "outcome";
	readonly score: number;
	readonly reason: string;
	readonly person?: PersonIs;
	readonly spend: EvalSpend;
	readonly differing: ReadonlyArray<Differing>;
	readonly unanswered?: ReadonlyArray<string>;
}

export interface WaitAnswered {
	readonly seq: number;
	readonly by: "recording" | "person";
}

export interface EvalRunKept {
	readonly person: PersonIs;
	readonly answers: ReadonlyArray<WaitAnswered>;
	readonly replayed: ReadonlyArray<JournalFact>;
}

export interface EvalSpend {
	readonly recorded: Spend;
	readonly replayed: Spend;
	readonly person: Spend;
	readonly judge: Spend;
}

const spendOf = (steps: ReadonlyArray<{ readonly cost: unknown }>): Spend => {
	const { calls, unpriced, credits, input, output } = costOfSteps(steps);
	return { calls, unpriced, credits, input, output };
};

const callsIn = (
	calls: ReadonlyArray<Usage>,
	reason: string,
	rates: Rates | undefined,
	at: Date,
) => calls.map((usage) => ({ cost: callCost(usage, { reason, rates, at }) }));

export interface EvaluateOptions<I, A, E, PE, JE> {
	readonly name: string;
	readonly case: string;
	readonly history: History;
	readonly outcome?: string | undefined;
	readonly flow: Flow<I, A, E> | ChangedFlow<Flow<I, A, E>>;
	readonly point: EvalPoint;
	readonly change: string;
	readonly pass?: EvalPass | undefined;
	readonly person: Person<PE>;
	readonly judge: Judge<JE>;
	readonly rates?: Rates | undefined;
	readonly files?: FileStore | undefined;
}

const isBoundary = (fact: JournalFact, name: string): boolean =>
	(fact.kind === "step_completed" && fact.payload.step === name) ||
	(fact.kind === "wait_started" && fact.payload.name === name);

const boundaryNames = (facts: ReadonlyArray<JournalFact>): Array<string> => [
	...new Set(
		facts.flatMap((fact) =>
			fact.kind === "step_completed"
				? [String(fact.payload.step)]
				: fact.kind === "wait_started"
					? [String(fact.payload.name)]
					: [],
		),
	),
];

export interface ResolvedPoint {
	readonly cutAt: number;
	readonly until?: number | undefined;
}

export const resolvePoint = (
	name: string,
	facts: ReadonlyArray<JournalFact>,
	point: EvalPoint,
): ResolvedPoint => {
	const own = facts.filter((fact) => !isCarried(fact));
	const names = () => boundaryNames(own).join(", ") || "none";
	const last = facts.reduce((max, fact) => Math.max(max, fact.seq), 0);
	let cutAt = 1;
	if (point.after !== undefined) {
		const after = point.after;
		const at = own.find((fact) => isBoundary(fact, after));
		const carried = facts.some(
			({ seq, payload }) =>
				isCarried({ seq }) &&
				(payload.step === after || payload.name === after),
		);
		if (at === undefined && carried) {
			throw new Error(
				`evaluate ${name}: the point ${point.name} cuts after ${after}, which ran in an earlier segment and is carried here as its answer; next: cut at a step or wait of this one (${names()}), or evaluate a history of ${snapshotIn(own)?.from}, the segment before`,
			);
		}
		if (at === undefined) {
			throw new Error(
				`evaluate ${name}: the point ${point.name} cuts after ${after}, which the history lacks; its steps and waits: ${names()}`,
			);
		}
		cutAt = at.seq;
	}
	if (!(cutAt >= 1 && cutAt < last)) {
		throw new Error(
			`evaluate ${name}: the point ${point.name} cuts at ${cutAt}, not below the history's last seq ${last}; next: cut at a step or wait the history ran past`,
		);
	}
	if (point.until === undefined) return { cutAt };
	const until = point.until;
	const stop = facts.find(
		(fact) => fact.seq > cutAt && isBoundary(fact, until),
	);
	if (stop === undefined) {
		throw new Error(
			`evaluate ${name}: the point ${point.name} stops at ${until}, which the history lacks after seq ${cutAt}; its steps and waits: ${names()}`,
		);
	}
	return { cutAt, until: stop.seq };
};

export const verdictBy = (
	rule: EvalPass,
	score: number,
	differing: number,
	by?: "outcome",
): "pass" | "fail" =>
	(
		by === "outcome"
			? rule.score !== undefined && score >= rule.score
			: (rule.score === undefined || score >= rule.score) &&
				(rule.differing === undefined || differing <= rule.differing)
	)
		? "pass"
		: "fail";

class Stopped {
	readonly _tag = "Stopped";
}

const stoppingAt = (
	store: Store,
	id: string,
	until: string,
): { readonly store: Store; readonly stopped: () => boolean } => {
	let stopped = false;
	return {
		stopped: () => stopped,
		store: {
			...store,
			append: (writes, options) =>
				stopped && writes.some((write) => write.entityId === id)
					? Effect.die(new Stopped())
					: Effect.tap(store.append(writes, options), (facts) =>
							Effect.sync(() => {
								if (
									facts.some(
										(fact) =>
											fact.entityId === id &&
											isBoundary(journalFact(fact), until),
									)
								) {
									stopped = true;
								}
							}),
						),
		},
	};
};

const TAG = "eval";

const WORKER = "eval";

const LEFT_BY_A_RUN = new Set([
	"run_failed",
	"flow_held",
	"step_conflicted",
	"flow_resumed",
	"answer_misfit",
	"answer_lost",
	"cost_corrected",
]);

const leftovers = (
	facts: ReadonlyArray<JournalFact>,
): ReadonlyArray<JournalFact> => {
	const open = new Set<unknown>();
	const kept = facts.filter((fact) => {
		if (LEFT_BY_A_RUN.has(fact.kind) || isPast(facts, fact)) return false;
		const step = fact.payload.step;
		if (fact.kind === "step_started") {
			if (open.has(step)) return false;
			open.add(step);
		} else if (fact.kind === "step_completed" || fact.kind === "step_failed") {
			open.delete(step);
		}
		return true;
	});
	return kept.length === facts.length ? facts : kept;
};

const journalOf = (facts: ReadonlyArray<Fact>): Array<JournalFact> =>
	laid(visible(facts)).map(journalFact);

const differingIn = (
	was: ReadonlyArray<JournalFact>,
	now: ReadonlyArray<JournalFact>,
	back: (payload: unknown) => unknown,
): Array<Differing> => {
	const differing: Array<Differing> = [];
	for (let i = 0; i < Math.max(was.length, now.length); i++) {
		const a = was[i];
		const b = now[i];
		if (
			a !== undefined &&
			b !== undefined &&
			a.kind === b.kind &&
			isDeepStrictEqual(
				withoutDropped(a.payload),
				withoutDropped(back(b.payload)),
			)
		) {
			continue;
		}
		differing.push({
			seq: (a ?? (b as JournalFact)).seq,
			recorded: a?.kind ?? null,
			replayed: b?.kind ?? null,
		});
	}
	return differing;
};

const recordedAnswer = (
	recorded: ReadonlyArray<JournalFact>,
	replayed: ReadonlyArray<JournalFact>,
	name: string,
	back: (payload: unknown) => unknown,
): { readonly name: string; readonly payload: unknown } | undefined => {
	const was = leftovers(recorded);
	const now = leftovers(replayed);
	if (differingIn(was.slice(0, now.length), now, back).length > 0)
		return undefined;
	const end = was[now.length];
	if (
		end?.kind !== "wait_ended" ||
		end.payload.name !== name ||
		!Object.hasOwn(end.payload, "payload")
	)
		return undefined;
	const { took, payload } = end.payload;
	return { name: typeof took === "string" ? took : name, payload };
};

const ANSWERED = service({
	name: "evalAnswer",
	description: "Answers a request of an eval's fork as the person asked.",
	input: Schema.Struct({
		request: Schema.String,
		granted: Schema.Boolean,
		reason: Schema.String,
	}),
	run: ({ request, granted, reason }) =>
		answerRequest(
			request,
			granted ? { granted: true } : { granted: false, reason },
		),
});

type RequestAnswer =
	| { readonly granted: true }
	| { readonly granted: false; readonly reason: string };

const answererOf = (
	opened: RequestOpened,
	seen: ReadonlyMap<string, string | null>,
	starter: { readonly id: string; readonly role: string } | undefined,
): { readonly by: string; readonly role: string | null } | undefined => {
	const by = opened.may.find((each) => userOf(each) !== undefined);
	const id = userOf(by);
	if (by !== undefined && id !== undefined) {
		return { by, role: seen.get(id) ?? null };
	}
	return starter !== undefined && opened.may.includes(`role:${starter.role}`)
		? { by: userParty(starter.id), role: starter.role }
		: undefined;
};

const answeredIn = (facts: ReadonlyArray<Fact>): Request | undefined => {
	const ordered = [...facts].sort((a, b) => a.seq - b.seq);
	for (let k = 1; k <= ordered.length; k++) {
		const read = requestOf(ordered.slice(0, k));
		if (
			read?.state === REQUEST_MOVES.request_granted.to ||
			read?.state === REQUEST_MOVES.request_declined.to
		) {
			return read;
		}
	}
	return undefined;
};

const grantIn = (answer: unknown): RequestAnswer | undefined => {
	if (!isObject(answer)) return undefined;
	if (answer.granted === true) return { granted: true };
	return answer.granted === false && typeof answer.reason === "string"
		? { granted: false, reason: answer.reason }
		: undefined;
};

const idsThrough = (value: unknown, id: (text: string) => string): unknown =>
	typeof value === "string"
		? id(value)
		: Array.isArray(value)
			? value.map((each) => idsThrough(each, id))
			: isObject(value)
				? Object.fromEntries(
						Object.entries(value).map(([key, each]) => [
							id(key),
							idsThrough(each, id),
						]),
					)
				: value;

export const changedStart = (
	fact: Fact,
	flow: Flow<never, unknown, unknown>,
	cut: ReadonlyArray<string> | undefined,
): Effect.Effect<Fact, InputRefused> => {
	const { input, from, by, parent, bounds, requests } = fact.payload;
	return startOf(`evaluate ${flow.name}`, fact.entityId, {
		flow: flow.name,
		input,
		takes: flow.input,
		version: flow.version,
		from: startedFrom(from),
		by: partyIn(by),
		cut: cut ?? startedCut(fact.payload.cut),
		listing: listingOf(flow),
		parent: typeof parent === "string" ? parent : undefined,
		bounds: bounds as Start["bounds"],
		requests: requests as Start["requests"],
		snapshot: snapshotIn([fact]),
	}).pipe(Effect.map((payload) => ({ ...fact, payload })));
};

export const evaluate = <I, A, E, PE, JE>(
	options: EvaluateOptions<I, A, E, PE, JE>,
): Effect.Effect<
	EvalResult & EvalRunKept,
	E | PE | JE | CheaperModel | UnpricedModel | StaleWrite | StoreError
> =>
	Effect.gen(function* () {
		const { name, history, point, change } = options;
		const given = options.flow;
		const { flow, cut: changedCut } =
			"body" in given ? { flow: given, cut: undefined } : given;
		const rule = options.pass ?? DEFAULT_PASS;
		const { outcome } = options;
		const by = outcome === undefined ? undefined : "outcome";
		if (by === "outcome" && rule.score === undefined) {
			return yield* Effect.die(
				new Error(
					`evaluate ${name}: the case ${options.case} holds an outcome, which the judge's score alone rules, and the rule names no score; next: give pass a score`,
				),
			);
		}
		if (rule.score === undefined && rule.differing === undefined) {
			return yield* Effect.die(
				new Error(
					`evaluate ${name}: the rule {} passes every run; next: give score, differing or both`,
				),
			);
		}
		yield* Effect.sync(() =>
			refuseErased(`evaluate ${name}: the history`, history.facts),
		);
		const original = standingCosts(
			journalOf(history.facts.filter((fact) => fact.entityId === history.id)),
		);
		const started = original.find((fact) => fact.kind === "flow_started");
		if (started === undefined || started.payload.flow !== flow.name) {
			return yield* Effect.die(
				new Error(
					`evaluate ${name}: the history is a ${String(started?.payload.flow)} flow, not ${flow.name}; next: keep the flow's name in the change`,
				),
			);
		}
		const resolved = yield* Effect.try({
			try: () => resolvePoint(name, original, point),
			catch: (error) => error,
		}).pipe(Effect.orDie);
		const { cutAt } = resolved;
		const cut = history.facts
			.filter((fact) => fact.entityId === history.id && fact.seq <= cutAt)
			.sort((a, b) => a.seq - b.seq)
			.at(-1)
			?.recordedAt.getTime();
		const ceiling = ceilings(
			history.facts.filter((fact) => fact.entityId === history.id),
			cutAt,
		);
		const inbox = inboxOf(childOf(history.id, TAG));
		const taken: Array<Fact> = history.facts
			.filter(
				(fact) =>
					fact.entityId === history.id &&
					fact.seq <= cutAt &&
					fact.kind === "wait_ended" &&
					typeof fact.payload.signal === "number",
			)
			.map((fact) => ({
				entityId: inbox,
				seq: Number(fact.payload.signal),
				kind: "message_received",
				payload: {
					type: "message_received",
					name:
						typeof fact.payload.took === "string"
							? fact.payload.took
							: fact.payload.name,
					payload: fact.payload.payload,
				},
				recordedAt: fact.recordedAt,
				version: 1,
			}));
		const passed = Math.max(
			0,
			...takenBounds(original.filter((fact) => fact.seq <= cutAt)).values(),
		);
		if (passed > 0 && taken.every((fact) => fact.seq < passed)) {
			taken.push({
				entityId: inbox,
				seq: passed,
				kind: "inbox_passed",
				payload: { type: "inbox_passed" },
				recordedAt: new Date(started.at),
				version: 1,
			});
		}
		const seeded = yield* Effect.orDie(
			Effect.forEach(history.facts, (fact) =>
				fact.entityId === history.id && fact.kind === "flow_started"
					? changedStart(fact, flow, changedCut)
					: Effect.succeed(fact),
			),
		);
		const store = memoryStore({
			facts: [
				...seeded.filter(
					(fact) =>
						fact.entityId === history.id ||
						(cut !== undefined &&
							fact.recordedAt.getTime() <= cut &&
							fact.seq <=
								(ceiling.get(fact.entityId) ?? Number.POSITIVE_INFINITY)),
				),
				...taken,
			],
		});
		for (const each of point.person ?? []) {
			if (!Object.hasOwn(flow.waits, each)) {
				return yield* Effect.die(
					new Error(
						`evaluate ${name}: the point ${point.name} names ${each} for its person, which the flow's waits do not list (${Object.keys(flow.waits).join(", ") || "none"}); next: name a wait the flow lists`,
					),
				);
			}
		}
		const forked = yield* store.fork(history.id, cutAt, TAG);
		const copies = new Set(forked.entities);
		const recordedId = (text: string): string => {
			if (text === forked.id) return history.id;
			const named = requestName(text, forked.id);
			if (named !== undefined) return requestAt(history.id, named);
			return copies.has(text) ? (forkedFrom(text, TAG) ?? text) : text;
		};
		const back = (payload: unknown): unknown => idsThrough(payload, recordedId);
		const recordedRequest = (name: string) =>
			history.facts.filter(
				(fact) => fact.entityId === requestAt(history.id, name),
			);
		const givenRoles = new Map<string, string | null>();
		const seen = new Map<string, string | null>();
		for (const id of requestIdsOf(original)) {
			const name = requestName(id, history.id);
			const read =
				name === undefined ? undefined : requestOf(recordedRequest(name));
			const ran = read?.ranAs;
			if (name === undefined || ran === undefined) continue;
			givenRoles.set(name, ran);
			const by = userOf(read?.by);
			if (by !== undefined) seen.set(by, ran);
		}
		const grants = (request: string): string | null | undefined => {
			const name = requestName(request, forked.id);
			return name === undefined ? undefined : givenRoles.get(name);
		};
		const forkRequest = (recorded: string): string | undefined => {
			const named = requestName(recorded, history.id);
			return named === undefined ? undefined : requestAt(forked.id, named);
		};
		const answerAs = (
			request: string,
			by: string | undefined,
			role: string | null | undefined,
			answer: RequestAnswer,
		) =>
			Effect.gen(function* () {
				const id = userOf(by);
				const done = yield* Effect.result(
					runService(
						ANSWERED,
						{
							request,
							granted: answer.granted,
							reason: answer.granted ? "" : answer.reason,
						},
						{
							source: "command",
							user:
								id === undefined
									? undefined
									: { id, ...(role == null ? {} : { role }) },
						},
						store,
					),
				);
				if (done._tag === "Success") {
					const name = requestName(request, forked.id);
					if (name !== undefined && !givenRoles.has(name)) {
						givenRoles.set(name, role ?? null);
					}
					return undefined;
				}
				const failure = done.failure;
				if (failure instanceof StaleWrite || failure instanceof StoreError) {
					return yield* Effect.fail(failure);
				}
				return failure.reason;
			});
		const recordedMove = (payload: unknown) =>
			Effect.gen(function* () {
				const asked =
					isObject(payload) && typeof payload.request === "string"
						? payload.request
						: undefined;
				const request = asked === undefined ? undefined : forkRequest(asked);
				const read =
					asked === undefined
						? undefined
						: answeredIn(
								history.facts.filter((fact) => fact.entityId === asked),
							);
				if (request === undefined || read === undefined) return false;
				const refused = yield* answerAs(
					request,
					read.by,
					read.role,
					read.state === REQUEST_MOVES.request_granted.to
						? { granted: true }
						: { granted: false, reason: read.reason ?? "" },
				);
				return refused === undefined;
			});
		const openOf = (
			journal: ReadonlyArray<JournalFact>,
			recorded: string | undefined,
		) =>
			Effect.gen(function* () {
				if (recorded !== undefined) {
					const id = forkRequest(recorded);
					const read =
						id === undefined ? undefined : requestOf(yield* store.load(id));
					return id !== undefined &&
						read !== undefined &&
						ANSWERABLE.has(read.state)
						? { id, request: read }
						: undefined;
				}
				const standing = yield* standingRequests(store, journal);
				return standing.find(
					({ id, request }) =>
						ANSWERABLE.has(request.state) &&
						requestName(id, forked.id) !== undefined,
				);
			});
		const personNames = new Set(point.person ?? []);
		const recordedAfter = original.filter((fact) => fact.seq > cutAt);
		const stopping =
			point.until === undefined
				? undefined
				: stoppingAt(store, forked.id, point.until);
		const answered = new Set<string>();
		const gave: Array<{
			readonly name: string;
			readonly opened: number;
			readonly by: WaitAnswered["by"];
		}> = [];
		const unanswered: Array<string> = [];
		const called: Record<"person" | "judge", Array<Usage>> = {
			person: [],
			judge: [],
		};
		const role = roleRecorded(original, cutAt);
		const starter = userOf(started.payload.by);
		const stated =
			starter !== undefined && typeof role?.role === "string"
				? { id: starter, role: role.role }
				: undefined;
		const answerOf = (wait: string) =>
			Object.hasOwn(flow.waits, wait) ? flow.waits[wait]?.answer : undefined;
		const answering = (to: string, payload: unknown) =>
			Effect.gen(function* () {
				const answer = answerOf(to);
				if (to === MESSAGE_WAIT && answer === "flow") {
					const inbox = inboxOf(forked.id);
					yield* store.append([
						{
							entityId: inbox,
							facts: [
								messageFact(
									inbox,
									to,
									payload,
									partyIn(started.payload.by),
									undefined,
								),
							],
						},
					]);
					return;
				}
				const holds = answer === undefined ? undefined : roleIn(answer);
				yield* signal(store, flow, forked.id, to, payload).pipe(
					provideCaller({
						source: "command",
						user:
							starter === undefined
								? undefined
								: {
										id: starter,
										...(holds === undefined ? {} : { role: holds }),
									},
					}),
				);
			});
		const priced = costed(original);
		const last = Math.max(...original.map(({ at }) => at));
		const pricedAt = (step: string): Date => {
			const call = priced.findLast((each) => each.step === step);
			return new Date(
				String(call?.cost.at ?? new Date(call?.fact.at ?? last).toISOString()),
			);
		};
		for (;;) {
			const ran = yield* Effect.result(
				runFlow(flow, {
					store: stopping?.store ?? store,
					id: forked.id,
					input: started.payload.input as I,
					worker: WORKER,
					files: options.files,
				}).pipe(
					Effect.provideService(GivenRole, role),
					Effect.provideService(GivenGrants, grants),
					Effect.provideService(PricedAt, pricedAt),
					Effect.catchDefect((defect) =>
						defect instanceof Stopped ? Effect.void : Effect.die(defect),
					),
				),
			);
			if (ran._tag === "Success") break;
			if (stopping?.stopped() === true) break;
			const failure: unknown = ran.failure;
			if (failure instanceof FlowFailed) break;
			if (!(failure instanceof Waiting)) {
				return yield* Effect.fail(
					ran.failure as Exclude<
						typeof ran.failure,
						FlowFailed | Waiting | VersionDiffers | BadFlowId | InputRefused
					>,
				);
			}
			const journal = journalOf(yield* store.load(forked.id));
			const opened = journal.findLast(
				(fact) =>
					fact.kind === "wait_started" && fact.payload.name === failure.name,
			);
			if (opened === undefined) {
				return yield* Effect.die(
					new Error(
						`evaluate ${name}: the run waits for ${failure.name}, and its journal holds no wait_started of it: a Waiting the body made itself; next: wait with waitFor or guard`,
					),
				);
			}
			const asked = `${failure.name}@${opened.seq}`;
			if (answered.has(asked)) {
				return yield* Effect.die(
					new Error(
						`evaluate ${name}: the wait ${failure.name} is still open after the person answered it; next: answer it with a payload the flow accepts`,
					),
				);
			}
			answered.add(asked);
			const answer = answerOf(failure.name);
			const mail = failure.name === MESSAGE_WAIT && answer === "flow";
			if (
				answer !== undefined &&
				!answeredBySignal(answer) &&
				!mail &&
				failure.name !== REQUEST_WAIT
			) {
				return yield* Effect.die(
					new Error(
						`evaluate ${name}: the run waits for ${failure.name}, answered flow: only a child flow's report (reportTo) or end answers it, and an eval runs no child; next: cut the eval after a step the flow runs once ${failure.name} has ended`,
					),
				);
			}
			const reply = recordedAnswer(
				recordedAfter,
				journal.filter((fact) => fact.seq > cutAt),
				failure.name,
				back,
			);
			const asRecorded =
				reply === undefined || personNames.has(reply.name) ? undefined : reply;
			const given =
				asRecorded !== undefined &&
				(asRecorded.name === REQUEST_WAIT
					? yield* recordedMove(asRecorded.payload)
					: yield* answering(asRecorded.name, asRecorded.payload).pipe(
							Effect.as(true),
							Effect.catchTags({
								NoSuchWait: () => Effect.succeed(false),
								NotAdmitted: () => Effect.succeed(false),
								PayloadRefused: () => Effect.succeed(false),
								NoSuchFlow: () => Effect.succeed(false),
								FlowEnded: () => Effect.succeed(false),
							}),
						));
			if (given) {
				gave.push({ name: failure.name, opened: opened.seq, by: "recording" });
				continue;
			}
			const or = opened.payload.or;
			const takesRequest =
				reply === undefined
					? failure.name === REQUEST_WAIT ||
						(Array.isArray(or) && or.includes(REQUEST_WAIT))
					: reply.name === REQUEST_WAIT;
			const request = takesRequest
				? yield* openOf(
						journal,
						reply !== undefined &&
							isObject(reply.payload) &&
							typeof reply.payload.request === "string"
							? reply.payload.request
							: undefined,
					)
				: undefined;
			if (request !== undefined) {
				const { opened: asked } = request.request;
				const as = answererOf(asked, seen, stated);
				if (as === undefined) {
					unanswered.push(recordedId(request.id));
					break;
				}
				const grant = grantIn(
					yield* options
						.person(
							{
								name: REQUEST_WAIT,
								kind: "request",
								reason: asked.why,
								call: asked.call,
								...(outcome === undefined ? {} : { outcome }),
							},
							journal,
						)
						.pipe(Effect.provideService(Calls, called.person)),
				);
				if (grant === undefined) {
					return yield* Effect.die(
						new Error(
							`evaluate ${name}: the person's answer to ${recordedId(request.id)} is not { granted: true } or { granted: false, reason }; next: give the person one of them`,
						),
					);
				}
				const refused = yield* answerAs(request.id, as.by, as.role, grant);
				if (refused !== undefined) {
					return yield* Effect.die(
						new Error(
							`evaluate ${name}: the person's answer to ${recordedId(request.id)} is refused: ${refused}; next: leave the eval's store to its run alone`,
						),
					);
				}
				gave.push({ name: failure.name, opened: opened.seq, by: "person" });
				continue;
			}
			if (failure.name === REQUEST_WAIT) {
				return yield* Effect.die(
					new Error(
						`evaluate ${name}: the run waits for ${REQUEST_WAIT}, and its fork holds no open request of its own to answer; next: cut the eval after a step that opens one`,
					),
				);
			}
			const reason = opened.payload.reason;
			const payload = yield* options
				.person(
					{
						name: failure.name,
						kind: opened.payload.kind === "guard" ? "guard" : "signal",
						...(typeof reason === "string" ? { reason } : {}),
						...(outcome === undefined ? {} : { outcome }),
					},
					journal,
				)
				.pipe(Effect.provideService(Calls, called.person));
			yield* answering(failure.name, payload).pipe(
				Effect.catchTags({
					NoSuchWait: () =>
						Effect.die(
							new Error(
								`evaluate ${name}: the run waits for ${failure.name}, which the flow's waits do not list: a Waiting the body made itself; next: wait with waitFor or guard`,
							),
						),
					NotAdmitted: (refused) =>
						Effect.die(
							new Error(
								`evaluate ${name}: the person answers ${failure.name} as the flow's starter, and the history's flow_started names none: ${refused.reason}; next: record by on the flow's start`,
							),
						),
					NoSuchFlow: () =>
						Effect.die(
							new Error(
								`evaluate ${name}: the run waits for ${failure.name}, and its fork holds no flow_started of ${flow.name}, which a waiting run's flow must; next: leave the eval's store to its run alone`,
							),
						),
					FlowEnded: (ended) =>
						Effect.die(
							new Error(
								`evaluate ${name}: the run waits for ${failure.name}, and its fork has ${ended.end}, which a waiting run's flow cannot have; next: leave the eval's store to its run alone`,
							),
						),
					PayloadRefused: (refused) =>
						Effect.die(
							new Error(
								`evaluate ${name}: the person's answer to ${failure.name} does not read by its schema: ${refused.issues}; next: give the person an answer the wait's schema reads`,
							),
						),
				}),
			);
			gave.push({ name: failure.name, opened: opened.seq, by: "person" });
		}
		const recorded = original.filter(
			(fact) =>
				fact.seq > cutAt &&
				(resolved.until === undefined || fact.seq <= resolved.until),
		);
		const forward = journalOf(yield* store.load(forked.id));
		const stop =
			point.until === undefined
				? undefined
				: forward.find(
						(fact) =>
							fact.seq > cutAt && isBoundary(fact, point.until as string),
					)?.seq;
		const replayed = forward.filter(
			(fact) => fact.seq > cutAt && (stop === undefined || fact.seq <= stop),
		);
		const table =
			options.rates ??
			("rates" in flow ? (flow as { readonly rates: Rates }).rates : undefined);
		const calledAt = yield* callInstant;
		yield* swapCheck(original, replayed, table);
		const differing = differingIn(
			leftovers(recorded),
			leftovers(replayed),
			back,
		);
		const verdict = yield* options
			.judge({
				flow: flow.name,
				case: options.case,
				...(outcome === undefined ? {} : { outcome }),
				change,
				cutAt,
				recorded,
				replayed,
				differing,
			})
			.pipe(Effect.provideService(Calls, called.judge));
		return {
			case: options.case,
			point: point.name,
			change,
			cutAt,
			...(resolved.until === undefined ? {} : { until: resolved.until }),
			verdict: verdictBy(rule, verdict.score, differing.length, by),
			...(by === undefined ? {} : { by }),
			score: verdict.score,
			reason: verdict.reason,
			spend: {
				recorded: spendOf(
					costed(original).filter(({ fact }) => recorded.includes(fact)),
				),
				replayed: spendOf(costed(replayed)),
				person: spendOf(callsIn(called.person, "person", table, calledAt)),
				judge: spendOf(callsIn(called.judge, "judge", table, calledAt)),
			},
			differing,
			...(unanswered.length === 0 ? {} : { unanswered }),
			person: options.person.is ?? SCRIPT,
			answers: gave.flatMap(({ name, opened, by }) => {
				const took = replayed.find(
					(fact) =>
						fact.seq > opened &&
						fact.kind === "wait_ended" &&
						fact.payload.name === name,
				);
				return took === undefined ? [] : [{ seq: took.seq, by }];
			}),
			replayed: replayed.map((fact) => ({
				...fact,
				payload: back(fact.payload) as JournalFact["payload"],
			})),
		};
	});

export interface EvalResults {
	readonly eval: string;
	readonly flow: string;
	readonly results: ReadonlyArray<EvalResult>;
}

export interface EvalNames {
	readonly eval: string;
	readonly flow: string;
	readonly cases: ReadonlyArray<string>;
	readonly points: ReadonlyArray<string>;
	readonly changes: ReadonlyArray<string>;
}

export interface EvalResultsRead extends EvalResults {
	readonly file: string;
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

export const isNumber = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);

export const isKind = (value: unknown): value is string | null =>
	value === null || typeof value === "string";

export const isPerson = (value: unknown): value is PersonIs =>
	isObject(value) &&
	(value.model === true
		? value.sight === "informed" || value.sight === "blind"
		: value.model === false && !Object.hasOwn(value, "sight"));

const keysAre = (
	value: Record<string, unknown>,
	keys: ReadonlyArray<string>,
	optional: ReadonlyArray<string> = [],
): boolean =>
	keys.every((key) => key in value) &&
	Object.keys(value).every(
		(key) => keys.includes(key) || optional.includes(key),
	);

const differingOf = (value: unknown): Differing | undefined =>
	isObject(value) &&
	keysAre(value, ["seq", "recorded", "replayed"]) &&
	isNumber(value.seq) &&
	isKind(value.recorded) &&
	isKind(value.replayed)
		? { seq: value.seq, recorded: value.recorded, replayed: value.replayed }
		: undefined;

const PARTS = ["recorded", "replayed", "person", "judge"] as const;

const SPEND_KEYS = ["calls", "unpriced", "credits", "input", "output"] as const;

const partOf = (value: unknown): Spend | undefined =>
	isObject(value) &&
	keysAre(value, SPEND_KEYS) &&
	SPEND_KEYS.every((key) => isNumber(value[key]))
		? {
				calls: value.calls as number,
				unpriced: value.unpriced as number,
				credits: value.credits as number,
				input: value.input as number,
				output: value.output as number,
			}
		: undefined;

export const spendIn = (value: unknown): EvalSpend | undefined => {
	if (!isObject(value) || !keysAre(value, PARTS)) return undefined;
	const [recorded, replayed, person, judge] = PARTS.map((part) =>
		partOf(value[part]),
	);
	return recorded === undefined ||
		replayed === undefined ||
		person === undefined ||
		judge === undefined
		? undefined
		: { recorded, replayed, person, judge };
};

const committedEntryOf = (value: unknown): EvalResult | undefined => {
	if (
		!isObject(value) ||
		!keysAre(
			value,
			[
				"case",
				"point",
				"change",
				"cutAt",
				"verdict",
				"score",
				"reason",
				"spend",
				"differing",
			],
			["until", "by", "person", "unanswered"],
		)
	) {
		return undefined;
	}
	const { point, change, cutAt, until, verdict, by, score, reason, person } =
		value;
	const spend = spendIn(value.spend);
	if (
		typeof value.case !== "string" ||
		typeof point !== "string" ||
		typeof change !== "string" ||
		!isNumber(cutAt) ||
		(until !== undefined && !isNumber(until)) ||
		(verdict !== "pass" && verdict !== "fail") ||
		(by !== undefined && by !== "outcome") ||
		!isNumber(score) ||
		typeof reason !== "string" ||
		(person !== undefined && !isPerson(person)) ||
		spend === undefined ||
		!Array.isArray(value.differing)
	) {
		return undefined;
	}
	const differing = value.differing.map(differingOf);
	if (differing.some((d) => d === undefined)) return undefined;
	const { unanswered } = value;
	if (
		unanswered !== undefined &&
		(!Array.isArray(unanswered) ||
			!unanswered.every((each) => typeof each === "string"))
	) {
		return undefined;
	}
	return {
		case: value.case,
		point,
		change,
		cutAt,
		...(until === undefined ? {} : { until }),
		verdict,
		...(by === undefined ? {} : { by }),
		score,
		reason,
		...(person === undefined ? {} : { person }),
		spend,
		differing: differing as ReadonlyArray<Differing>,
		...(unanswered === undefined
			? {}
			: { unanswered: unanswered as ReadonlyArray<string> }),
	};
};

export const readEvalResults = (
	root: string,
	file: string,
): null | "unreadable" | EvalResultsRead => {
	const path = join(root, file);
	if (!existsSync(path)) return null;
	let held: unknown;
	try {
		held = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return "unreadable";
	}
	if (
		!isObject(held) ||
		!keysAre(held, ["eval", "flow", "results"]) ||
		typeof held.eval !== "string" ||
		typeof held.flow !== "string" ||
		!Array.isArray(held.results)
	) {
		return "unreadable";
	}
	const results = held.results.map(committedEntryOf);
	if (results.some((r) => r === undefined)) return "unreadable";
	return {
		file,
		eval: held.eval,
		flow: held.flow,
		results: results as ReadonlyArray<EvalResult>,
	};
};

export const committedResults = (
	path: string,
	name: string,
): ReadonlyArray<EvalResult> => {
	const held = readEvalResults(dirname(path), basename(path));
	if (held === null) return [];
	if (held === "unreadable" || held.eval !== name)
		throw new Error(
			`${path} is not a committed result of the eval ${name}, each entry naming its case, point and change and holding its spend; next: restore it from version control, or remove it, run the eval and accept again`,
		);
	return held.results;
};

export const writeTemporary = (path: string, text: string): void => {
	rmSync(path, { force: true });
	writeFileSync(path, text, { flag: "wx" });
};

export const writeWhole = (path: string, text: string): void => {
	const temporary = `${path}.${process.pid}.tmp`;
	try {
		writeTemporary(temporary, text);
		renameSync(temporary, path);
	} catch (error) {
		rmSync(temporary, { force: true });
		throw error;
	}
};

export const writeNew = (path: string, text: string): void => {
	const temporary = `${path}.${process.pid}.tmp`;
	try {
		writeTemporary(temporary, text);
		linkSync(temporary, path);
	} finally {
		rmSync(temporary, { force: true });
	}
};

const entryOf = (result: EvalResult): EvalResult => ({
	case: result.case,
	point: result.point,
	change: result.change,
	cutAt: result.cutAt,
	...(result.until === undefined ? {} : { until: result.until }),
	verdict: result.verdict,
	...(result.by === undefined ? {} : { by: result.by }),
	score: result.score,
	reason: result.reason,
	...(result.person === undefined ? {} : { person: result.person }),
	spend: result.spend,
	differing: result.differing,
	...(result.unanswered === undefined ? {} : { unanswered: result.unanswered }),
});

export const writeResults = (
	path: string,
	names: EvalNames,
	results: ReadonlyArray<EvalResult>,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const held = committedResults(path, names.eval);
		const pick = (list: ReadonlyArray<EvalResult>, cell: CellNames) =>
			list.find((each) => sameCell(each, cell));
		const ordered = names.cases.flatMap((name) =>
			names.points.flatMap((point) =>
				names.changes.flatMap((change) => {
					const cell = { case: name, point, change };
					const result = pick(results, cell) ?? pick(held, cell);
					return result === undefined ? [] : [entryOf(result)];
				}),
			),
		);
		const file: EvalResults = {
			eval: names.eval,
			flow: names.flow,
			results: ordered,
		};
		mkdirSync(dirname(path), { recursive: true });
		writeWhole(path, `${JSON.stringify(file, null, "\t")}\n`);
	});

type CellNames = Pick<EvalResult, "case" | "point" | "change">;

const sameCell = (a: CellNames, b: CellNames): boolean =>
	a.case === b.case && a.point === b.point && a.change === b.change;

export const EVAL_ENV = {
	case: "PSYTOGEN_EVAL_CASE",
	point: "PSYTOGEN_EVAL_POINT",
	change: "PSYTOGEN_EVAL_CHANGE",
	report: "PSYTOGEN_EVAL_REPORT",
	runs: "PSYTOGEN_EVAL_RUNS",
	accept: "PSYTOGEN_EVAL_ACCEPT",
} as const;

export const evalConfig = (
	kind: keyof typeof EVAL_ENV,
	env: Readonly<Record<string, string | undefined>> | undefined,
): string | undefined =>
	env === undefined ? configOf(EVAL_ENV[kind]) : env[EVAL_ENV[kind]];

const HISTORY_SUFFIX = ".history.json";

const OUTCOME_SUFFIX = ".outcome.md";

export const CASES_DIR = "cases";

export const RECORDED_CASE = "recorded";

export const CASE_NAME = /^[a-z][a-z0-9-]{0,63}$/;

export const caseFile = (name: string): string =>
	`${CASES_DIR}/${name}${HISTORY_SUFFIX}`;

export const outcomeFile = (name: string): string =>
	`${CASES_DIR}/${name}${OUTCOME_SUFFIX}`;

const blankFile = (path: string): boolean => {
	const file = openSync(path, "r");
	try {
		const decoder = new TextDecoder();
		const chunk = Buffer.alloc(4096);
		for (let n = readSync(file, chunk); n > 0; n = readSync(file, chunk))
			if (decoder.decode(chunk.subarray(0, n), { stream: true }).trim() !== "")
				return false;
		return decoder.decode().trim() === "";
	} finally {
		closeSync(file);
	}
};

export const readEvalCases = (
	dir: string,
	shown: string = dir,
): {
	readonly cases: ReadonlyArray<string>;
	readonly outcomes: ReadonlyArray<string>;
	readonly refused?: string;
} => {
	const at = join(dir, CASES_DIR);
	const named = join(shown, CASES_DIR);
	const names = new Set([RECORDED_CASE]);
	const outcomes = new Set<string>();
	let refused: string | undefined;
	if (existsSync(at) && !lstatSync(at).isDirectory())
		refused = `eval: ${named} is no directory of its own, as an eval's ${CASES_DIR} is; next: make it a directory holding each <case>${HISTORY_SUFFIX}`;
	else if (existsSync(at)) {
		for (const entry of readdirSync(at, { withFileTypes: true })) {
			const suffix = [HISTORY_SUFFIX, OUTCOME_SUFFIX].find((each) =>
				entry.name.endsWith(each),
			);
			if (suffix === undefined) continue;
			const name = entry.name.slice(0, -suffix.length);
			if (entry.isFile() && CASE_NAME.test(name))
				(suffix === HISTORY_SUFFIX ? names : outcomes).add(name);
			else
				refused ??= `eval: ${join(named, entry.name)} is no ${suffix === HISTORY_SUFFIX ? "case: a case" : "outcome: an outcome"} is a file of its own named <case>${suffix}, <case> as ${CASE_NAME.source}; next: rename it or move it out of ${CASES_DIR}/`;
		}
		for (const name of [...outcomes].sort()) {
			const file = name + OUTCOME_SUFFIX;
			const why = !names.has(name)
				? `is the outcome of no case: no ${name}${HISTORY_SUFFIX} beside it; next: write the case's history there, or rename the outcome`
				: blankFile(join(at, file))
					? "is empty: an outcome says in plain words what the case's run must come to; next: write it, or remove the file"
					: undefined;
			if (why === undefined) continue;
			outcomes.delete(name);
			refused ??= `eval: ${join(named, file)} ${why}`;
		}
	}
	const listed = { cases: [...names].sort(), outcomes: [...outcomes].sort() };
	return refused === undefined ? listed : { ...listed, refused };
};

export const caseOutcome = (dir: string, name: string): string =>
	readFileSync(join(dir, outcomeFile(name)), "utf8").trim();

export interface EvalCase {
	readonly name: string;
	readonly history: History;
	readonly outcome?: string;
	readonly files?: FileStore;
}

export const FILES_DIR = "files";

export const caseFiles = (dir: string, history: History): FileStore => {
	const erased = new Set(
		history.facts.flatMap((fact) =>
			fact.kind === "step_completed" && Array.isArray(fact.payload.erased)
				? fact.payload.erased.map(String)
				: [],
		),
	);
	return {
		read: (file) =>
			Effect.suspend((): Effect.Effect<FileRead, string> => {
				if (!SHA256_HEX.test(file.sha256)) {
					return Effect.fail("its hash is no SHA-256 in lowercase hex");
				}
				const named = `${CASES_DIR}/${FILES_DIR}/${file.sha256}`;
				const path = join(dir, named);
				if (statSync(path, { throwIfNoEntry: false })?.isFile() === true) {
					return Effect.succeed({
						state: "present",
						bytes: new Uint8Array(readFileSync(path)),
					});
				}
				return erased.has(file.sha256)
					? Effect.succeed({ state: "erased" })
					: Effect.fail(
							`the eval holds no ${named}, and its history sent the file; next: copy its bytes there`,
						);
			}),
	};
};

const flowOf = (history: History): unknown =>
	journalOf(history.facts.filter((fact) => fact.entityId === history.id)).find(
		(fact) => fact.kind === "flow_started",
	)?.payload.flow;

export const evalCases = <E>(
	dir: string,
	record: () => Effect.Effect<History, E>,
): Effect.Effect<ReadonlyArray<EvalCase>, E> =>
	Effect.gen(function* () {
		const read = readEvalCases(dir);
		if (read.refused !== undefined)
			return yield* Effect.die(new Error(read.refused));
		const cases: Array<EvalCase> = [];
		for (const name of read.cases) {
			const path = join(dir, caseFile(name));
			const history =
				name === RECORDED_CASE
					? yield* historyAt(path, record)
					: parseHistory(path, readFileSync(path, "utf8"));
			const files = caseFiles(dir, history);
			cases.push(
				read.outcomes.includes(name)
					? { name, history, files, outcome: caseOutcome(dir, name) }
					: { name, history, files },
			);
		}
		const recorded = cases.find((each) => each.name === RECORDED_CASE);
		const flow = recorded === undefined ? undefined : flowOf(recorded.history);
		const other = cases.find((each) => flowOf(each.history) !== flow);
		if (other !== undefined)
			return yield* Effect.die(
				new Error(
					`eval: ${join(dir, caseFile(other.name))} is a history of the flow ${String(flowOf(other.history))}, not ${String(flow)}, the eval's; next: write it from an instance of ${String(flow)}`,
				),
			);
		return cases;
	});

export type ListedCase = { readonly name: string; readonly history?: History };

export type EvalCell<C extends ListedCase = EvalCase> = Omit<C, "name"> & {
	readonly case: string;
	readonly point: EvalPoint;
	readonly change: string;
};

export interface EvalCells<C extends ListedCase = EvalCase> {
	readonly cells: ReadonlyArray<EvalCell<C>>;
	readonly left: ReadonlyArray<{
		readonly case: string;
		readonly point: string;
	}>;
	readonly cuts: ReadonlyArray<{
		readonly case: string;
		readonly point: string;
		readonly cutAt: number;
	}>;
}

export const evalCells = <C extends ListedCase = EvalCase>(
	name: string,
	cases: ReadonlyArray<C>,
	points: EvalPoints,
	changes: Readonly<Record<string, unknown>>,
	env?: Readonly<Record<string, string | undefined>>,
): EvalCells<C> => {
	if (!Object.hasOwn(changes, "none")) {
		throw new Error(
			`eval ${name}: its changes lack none, the flow as recorded; next: add none`,
		);
	}
	const only = (
		kind: "case" | "point" | "change",
		names: ReadonlyArray<string>,
	) => {
		const given = evalConfig(kind, env);
		if (given === undefined || given === "") return names;
		if (!names.includes(given)) {
			throw new Error(
				`eval ${name} has no ${kind} ${given}${kind === "case" ? `: no ${caseFile(given)}` : ""}; its ${kind}s: ${names.join(", ")}`,
			);
		}
		return [given];
	};
	const caseNames = only(
		"case",
		cases.map((each) => each.name),
	);
	const pointNames = only("point", Object.keys(points));
	const changeNames = only("change", Object.keys(changes));
	const reached = cases.map(() => new Map<string, number>());
	const missed = cases.map(({ history }, i) => {
		const misses = new Map<string, unknown>();
		if (history === undefined) return misses;
		const own = journalOf(
			history.facts.filter((fact) => fact.entityId === history.id),
		);
		for (const pointName of pointNames) {
			try {
				reached[i]?.set(
					pointName,
					resolvePoint(name, own, { name: pointName, ...points[pointName] })
						.cutAt,
				);
			} catch (error) {
				misses.set(pointName, error);
			}
		}
		return misses;
	});
	const named = cases.findIndex((each) => each.name === RECORDED_CASE);
	for (const pointName of pointNames) {
		if (missed.length > 0 && missed.every((misses) => misses.has(pointName)))
			throw missed[Math.max(named, 0)]?.get(pointName);
	}
	const cells: Array<EvalCell<C>> = [];
	const left: Array<{ case: string; point: string }> = [];
	const cuts: Array<{ case: string; point: string; cutAt: number }> = [];
	cases.forEach((each, i) => {
		if (!caseNames.includes(each.name)) return;
		const { name: caseName, ...held } = each;
		for (const pointName of pointNames) {
			if (missed[i]?.has(pointName)) {
				left.push({ case: caseName, point: pointName });
				continue;
			}
			const cutAt = reached[i]?.get(pointName);
			if (cutAt !== undefined)
				cuts.push({ case: caseName, point: pointName, cutAt });
			const point = { name: pointName, ...points[pointName] };
			for (const change of changeNames) {
				cells.push({ case: caseName, ...held, point, change });
			}
		}
	});
	if (cells.length === 0 && left.length > 0)
		throw new Error(
			`eval ${name}: nothing to run, ${left.map((l) => `the case ${l.case} never reaching the point ${l.point}`).join(", ")}; next: name a case and a point it reaches`,
		);
	return { cells, left, cuts };
};

export interface ListedCell {
	readonly case: string;
	readonly point: string;
	readonly until?: string;
	readonly change: string;
}

export interface ListedHistory {
	readonly id: string;
	readonly by?: string;
	readonly count: number;
	readonly bytes: number;
	readonly last: {
		readonly seq: number;
		readonly kind: string;
		readonly payload: { readonly [key: string]: unknown };
	} | null;
	readonly state: string;
}

export interface ListedCaseHead {
	readonly name: string;
	readonly outcome: boolean;
	readonly history: ListedHistory | null;
}

export const listedCells = (
	dir: string,
	name: string,
	points: EvalPoints,
	changes: ReadonlyArray<string>,
	shown: string = dir,
):
	| {
			readonly cases: ReadonlyArray<ListedCaseHead>;
			readonly cells: ReadonlyArray<ListedCell>;
			readonly left: EvalCells["left"];
			readonly cuts: EvalCells["cuts"];
	  }
	| { readonly refused: string } => {
	const read = readEvalCases(dir, shown);
	if (read.refused !== undefined) return { refused: read.refused };
	try {
		const heads: Array<ListedCaseHead> = [];
		const cases = read.cases.map((each): ListedCase => {
			const path = join(dir, caseFile(each));
			const outcome = read.outcomes.includes(each);
			if (!existsSync(path)) {
				heads.push({ name: each, outcome, history: null });
				return { name: each };
			}
			const text = readFileSync(path, "utf8");
			const history = parseHistory(join(shown, caseFile(each)), text);
			const journal = history.facts
				.filter((fact) => fact.entityId === history.id)
				.sort((a, b) => a.seq - b.seq);
			const own = visible(journal);
			const last = own.at(-1);
			heads.push({
				name: each,
				outcome,
				history: {
					id: history.id,
					...(history.by === undefined ? {} : { by: history.by }),
					count: own.length,
					bytes: Buffer.byteLength(text),
					last:
						last === undefined
							? null
							: { seq: last.seq, kind: last.kind, payload: last.payload },
					state: rowOf(history.id, journal, own, []).state,
				},
			});
			return { name: each, history };
		});
		const planned = evalCells(
			name,
			cases,
			points,
			Object.fromEntries(changes.map((change) => [change, change])),
			{},
		);
		return {
			cases: heads,
			cells: planned.cells.map(({ point, ...c }) => ({
				case: c.case,
				point: point.name,
				...(point.until === undefined ? {} : { until: point.until }),
				change: c.change,
			})),
			left: planned.left,
			cuts: planned.cuts,
		};
	} catch (error) {
		return { refused: error instanceof Error ? error.message : String(error) };
	}
};

const committedFor = (
	result: EvalResult,
	committed: ReadonlyArray<EvalResult>,
): EvalResult | undefined => committed.find((each) => sameCell(each, result));

const agrees = (
	result: EvalResult,
	committed: ReadonlyArray<EvalResult>,
): boolean =>
	result.verdict === (committedFor(result, committed)?.verdict ?? "pass");

const differingText = (differing: ReadonlyArray<Differing>): string =>
	differing.length === 0
		? "none"
		: `${differing.length}: ${differing
				.map(
					(d) =>
						`seq ${d.seq} ${d.recorded ?? "none"} → ${d.replayed ?? "none"}`,
				)
				.join(" · ")}`;

export const cellAddress = (
	target: string,
	cell: Pick<EvalResult, "case" | "point">,
): string => `${target}/${cell.case}:${cell.point}`;

export const agreement = (
	target: string,
	result: EvalResult,
	committed: ReadonlyArray<EvalResult>,
): string | undefined => {
	if (agrees(result, committed)) return undefined;
	const entry = committedFor(result, committed);
	const at = cellAddress(target, result);
	return `${at} under ${result.change}: ${result.verdict}, ${entry === undefined ? "nothing committed" : `committed ${entry.verdict}`}; differing ${differingText(result.differing)}; accept it with psytogen eval ${at} --change ${result.change} --accept`;
};

export interface ReportAgainst {
	readonly committed: ReadonlyArray<EvalResult>;
	readonly accepted: boolean;
}

export function reportRun(
	planned: EvalCells,
	results: ReadonlyArray<EvalResult>,
	against: ReportAgainst,
): Effect.Effect<void>;
export function reportRun(
	path: string | undefined,
	planned: EvalCells,
	results: ReadonlyArray<EvalResult>,
	against: ReportAgainst,
): Effect.Effect<void>;
export function reportRun(
	...given:
		| readonly [EvalCells, ReadonlyArray<EvalResult>, ReportAgainst]
		| readonly [
				string | undefined,
				EvalCells,
				ReadonlyArray<EvalResult>,
				ReportAgainst,
		  ]
): Effect.Effect<void> {
	return Effect.sync(() => {
		const [path, planned, results, against] =
			given.length === 3 ? [evalConfig("report", undefined), ...given] : given;
		if (path === undefined || path === "") return;
		writeFileSync(
			path,
			`${JSON.stringify({
				cells: planned.cells.length,
				left: planned.left,
				accepted: against.accepted,
				results: results.map((result) => ({
					case: result.case,
					point: result.point,
					change: result.change,
					verdict: result.verdict,
					agrees: against.accepted || agrees(result, against.committed),
				})),
			})}\n`,
		);
	});
}
