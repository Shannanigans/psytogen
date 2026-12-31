import { Effect } from "effect";
import { carryOf } from "./cost.js";
import { startWhose } from "./engine-text.js";
import {
	currentSegment,
	describeError,
	type Exhausted,
	type Flow,
	failureWords,
	holderOf,
	listingOf,
	replayOver,
	sameFailure,
	startedAt,
	startedCut,
	startedFrom,
	startOf,
	ThreadPassed,
	takenBounds,
	withdrawals,
} from "./flow.js";
import {
	type FlowId,
	flowParty,
	nextSegment,
	type PartyId,
	partyIn,
	segmentOf,
	standingOn,
} from "./id.js";
import { startedVersion } from "./instances.js";
import {
	holdReasonOf,
	isPast,
	type JournalFact,
	type Journalled,
	journalFact,
	lifecycleOf,
	over,
} from "./lifecycle.js";
import { unlessRunning } from "./lock.js";
import {
	isStanding,
	isWithdrawn,
	requestIdsOf,
	requestsOf,
} from "./request.js";
import { instanceErasure } from "./running.js";
import {
	type Carried,
	isCarried,
	laid,
	type Snapshot,
	snapshotIn,
} from "./snapshot.js";
import { type InstanceState, isOutsideEnd } from "./states.js";
import {
	type Fact,
	type NewFact,
	type StaleWrite,
	type Store,
	type StoreError,
	visible,
} from "./store.js";

export interface Opening<I> extends Pick<Snapshot, "passed" | "open"> {
	readonly input: I;
}

export interface Cut {
	readonly before?: string | undefined;
	readonly to?: number | undefined;
}

export interface OldInstance {
	readonly id: string;
	readonly version: string;
	readonly input: unknown;
	readonly facts: ReadonlyArray<Fact>;
	readonly snapshot: (cut?: Cut) => Opening<unknown>;
}

export interface Migration<I> {
	readonly opening: (old: OldInstance) => Opening<I>;
}

export function migration<I, S>(of: {
	readonly snapshot: (old: OldInstance) => S;
	readonly transform: (snapshot: S) => Opening<I>;
}): Migration<I>;
export function migration<I>(of: {
	readonly transform: (snapshot: Opening<unknown>) => Opening<I>;
}): Migration<I>;
export function migration(of?: {
	readonly snapshot?: (old: OldInstance) => Opening<unknown>;
}): Migration<never>;
export function migration({
	snapshot = (old: OldInstance) => old.snapshot(),
	transform = (taken: never) => taken,
}: {
	readonly snapshot?: (old: OldInstance) => unknown;
	readonly transform?: ((snapshot: never) => Opening<unknown>) | undefined;
} = {}): Migration<unknown> {
	return { opening: (old) => transform(snapshot(old) as never) };
}

const ANSWERS = [
	"step_completed",
	"step_failed",
	"wait_ended",
	"guard_refused",
] as const;

const carriedAs = <K extends string>(
	kind: K,
	{ at, payload: { cost: _, ...payload } }: JournalFact,
): Carried<K> => ({ kind, at, payload: payload as NewFact });

const stoppedBy = (
	life: Journalled<JournalFact>,
	answers: ReadonlyArray<JournalFact>,
	flow: string,
): JournalFact | undefined => {
	if (life.state === "held") {
		return holdReasonOf(life.hold) === "step"
			? answers.findLast(
					({ kind, payload }) =>
						kind === "step_failed" && payload.step === life.hold.payload.step,
				)
			: undefined;
	}
	return life.state === "ended" && life.how === "failed"
		? answers.findLast((fact) => {
				const words = failureWords(fact, flow);
				return (
					words !== undefined && sameFailure(life.end.payload.error, words)
				);
			})
		: undefined;
};

const isNamed = (
	{ payload }: { readonly payload: NewFact },
	name: string,
): boolean => payload.step === name || payload.name === name;

const unheld = (
	shown: ReadonlyArray<Fact>,
	{ before }: Cut,
): string | undefined =>
	before === undefined ||
	[...laid(shown), ...(snapshotIn(shown)?.open ?? [])].some((fact) =>
		isNamed(fact, before),
	)
		? undefined
		: `it holds no step, wait or guard named "${before}": it has not reached it, or knows it by no such name; next: migrate it without before, or give before a name its journal holds`;

export const snapshotOf = (
	facts: ReadonlyArray<Fact>,
	{ before, to }: Cut = {},
	withdrawn: ReadonlyArray<string> = [],
): Opening<unknown> => {
	const shown = visible(facts).filter((fact) => !isCarried(fact));
	const all = laid(shown).map(journalFact);
	const own = all.filter((fact) => !isCarried(fact) && !isOutsideEnd(fact));
	const started = own.find((fact) => fact.kind === "flow_started");
	if (started === undefined) {
		throw new Error(
			`snapshotOf: the facts hold no flow_started; next: give the facts of a flow's journal, store.load(id)`,
		);
	}
	const missing = unheld(shown, { before });
	if (missing !== undefined) throw new Error(`snapshotOf: ${missing}`);
	const isAnswer = (fact: JournalFact) =>
		ANSWERS.some((kind) => kind === fact.kind);
	const end = all.findIndex(
		(fact) =>
			(to !== undefined && fact.seq > to) ||
			(before !== undefined &&
				(isAnswer(fact) || fact.kind === "wait_started") &&
				isNamed(fact, before)),
	);
	const kept = end === -1 ? all : all.slice(0, end);
	const answers = all.filter(isAnswer);
	const life = lifecycleOf(own);
	const stopped = stoppedBy(life, answers, String(started.payload.flow));
	const verdict =
		stopped?.kind === "guard_refused"
			? answers
					.slice(0, answers.indexOf(stopped))
					.findLast(
						({ kind, payload }) =>
							kind === "wait_ended" && payload.name === stopped.payload.name,
					)
			: undefined;
	const { wait } = life;
	const asked = kept
		.filter((fact) => fact.kind === "wait_started")
		.map(({ payload }) => payload.name);
	const cutInCarried = end !== -1 && isCarried(all[end] as JournalFact);
	return {
		input: started.payload.input,
		passed: kept.flatMap((fact) => {
			const kind = ANSWERS.find((each) => each === fact.kind);
			return kind === undefined ||
				fact === stopped ||
				fact === verdict ||
				isPast(all, fact) ||
				requestIdsOf([fact]).some((id) => withdrawn.includes(id))
				? []
				: [carriedAs(kind, fact)];
		}),
		open: [
			...(cutInCarried ? [] : (snapshotIn(shown)?.open ?? [])).filter(
				({ payload }) =>
					payload.name !== before && !asked.includes(payload.name),
			),
			...(wait !== undefined && kept.includes(wait)
				? [carriedAs("wait_started", wait)]
				: []),
		],
	};
};

export class NotMigrated extends Error {
	readonly _tag = "NotMigrated";
	constructor(
		readonly id: string,
		readonly reason: string,
	) {
		super(`${id} is not migrated: ${reason}`);
	}
}

export interface MigrateOptions extends Cut {
	readonly apply?: boolean | undefined;
	readonly by?: PartyId | undefined;
	readonly standing?: boolean | undefined;
}

export interface Migrated {
	readonly id: string;
	readonly next: string;
	readonly from: string;
	readonly to: string;
	readonly state: InstanceState;
	readonly live?: string;
	readonly exhausted?: Exhausted;
	readonly problem?: { readonly reason: string; readonly next: string };
	readonly unreached: ReadonlyArray<string>;
	readonly leftOut: ReadonlyArray<{
		readonly step: string;
		readonly entities: ReadonlyArray<string>;
	}>;
	readonly told?: string;
	readonly applied: boolean;
}

const entitiesIn = ({ payload }: { readonly payload: NewFact }) =>
	Array.isArray(payload.entities)
		? payload.entities.filter((each) => typeof each === "string")
		: [];

const answered = (at: number, { step: _, ...payload }: NewFact): string =>
	JSON.stringify([at, payload.result, payload.entities]);

export const stepsLeft = (
	facts: ReadonlyArray<Fact>,
	passed: Opening<unknown>["passed"],
): ReadonlyArray<Fact> => {
	const had = new Set(facts.map(({ payload }) => payload.step));
	const carried = new Set(passed.map(({ payload }) => payload.step));
	const renamed = new Set(
		passed
			.filter(({ payload }) => !had.has(payload.step))
			.map(({ at, payload }) => answered(at, payload)),
	);
	return facts.filter(
		({ kind, payload, recordedAt }) =>
			kind === "step_completed" &&
			!carried.has(payload.step) &&
			!renamed.has(answered(recordedAt.getTime(), payload)),
	);
};

const endsOf = (
	facts: ReadonlyArray<{ readonly kind: string; readonly payload: NewFact }>,
	name: unknown,
): number =>
	facts.filter(
		({ kind, payload }) => kind === "wait_ended" && payload.name === name,
	).length;

export const migrate = <I, A, E>(
	store: Store,
	definition: Flow<I, A, E>,
	id: string,
	options: MigrateOptions = {},
): Effect.Effect<
	Migrated,
	NotMigrated | ThreadPassed | StaleWrite | StoreError
> =>
	Effect.flatMap(currentSegment(store, id), (segment) => {
		const crossing = crossed(store, definition, segment, options, id);
		return options.apply === true
			? unlessRunning(
					store,
					segment,
					crossing,
					() =>
						new NotMigrated(
							segment,
							"it is running now; next: migrate it again",
						),
				)
			: crossing;
	});

const answerOf = <A>(which: string, id: string, answer: () => A): A => {
	let answered: A;
	try {
		answered = answer();
	} catch (error) {
		throw new Error(
			`${which} threw migrating ${id}: ${describeError(error)}; next: correct it`,
		);
	}
	if (typeof (answered as { then?: unknown } | null)?.then === "function") {
		throw new Error(
			`${which} answered a promise migrating ${id}; next: answer the opening itself, synchronously`,
		);
	}
	try {
		JSON.stringify(answered);
	} catch (error) {
		throw new Error(
			`${which} answered what JSON cannot write migrating ${id}: ${describeError(error)}; next: answer plain JSON`,
		);
	}
	return answered;
};

const crossed = <I, A, E>(
	store: Store,
	definition: Flow<I, A, E>,
	id: string,
	{ apply = false, by, standing: stands = false, ...cut }: MigrateOptions,
	asked: string,
): Effect.Effect<
	Migrated,
	NotMigrated | ThreadPassed | StaleWrite | StoreError
> =>
	Effect.gen(function* () {
		const refused = (reason: string) =>
			Effect.fail(new NotMigrated(id, reason));
		if (by !== undefined && partyIn(by) === undefined) {
			return yield* Effect.die(
				new Error(
					`migrate: by ${JSON.stringify(by)} is no party id; next: name who migrates it as <kind>:<name>, such as user:<id>, or give none`,
				),
			);
		}
		const { name, version } = definition;
		const rows = yield* store.load(id);
		const shown = visible(rows);
		const own = shown.map(journalFact);
		const started = own.find((fact) => fact.kind === "flow_started");
		if (started === undefined) return yield* refused("it is no flow");
		if (started.payload.flow !== name) {
			return yield* refused(
				`it is a ${String(started.payload.flow)} flow, not ${name}`,
			);
		}
		const life = lifecycleOf(own);
		const facts = laid(shown);
		const erasure = yield* instanceErasure(store, id);
		if (erasure !== undefined) {
			return yield* refused(
				`it is ${erasure.words}: a new segment would run on what is left; next: start a new flow`,
			);
		}
		if (over(life)) {
			if (life.how === "closed") {
				return yield* refused(
					`it closed into ${String(life.end.payload.to)} while it was read; next: migrate it again`,
				);
			}
			if (life.how === "completed") return yield* refused("it completed");
			if (life.how === "ended") {
				const why = `it was ended for good, ${String(life.end.payload.error)}`;
				if (!stands || segmentOf(id).first !== standingOn(name)) {
					return yield* refused(why);
				}
				if (by === undefined) {
					return yield* refused(
						`${why}; next: say who begins this standing flow again, --by user:<id> (by in code)`,
					);
				}
			}
		}
		const from = startedVersion(id, started);
		if (asked !== id && cut.to !== undefined) {
			return yield* refused(
				`${asked} closed, so the seq ${cut.to} given is of no fact of this one; next: give a seq of its journal and its own id, or a name before which to end`,
			);
		}
		if (
			asked !== id &&
			from === version &&
			life.state !== "ended" &&
			life.state !== "held"
		) {
			return yield* refused(
				`${asked} goes on as it, at version "${version}" already, neither failed nor held; next: give its own id to open it again`,
			);
		}
		const { migrations = {} } = definition;
		const chosen = Object.hasOwn(migrations, from)
			? migrations[from]
			: from === version
				? migration()
				: undefined;
		if (chosen === undefined) {
			return yield* refused(
				`${name} states no migration from version "${from}" to "${version}"; next: declare migrations["${from}"]`,
			);
		}
		const missing = unheld(shown, cut);
		if (missing !== undefined) return yield* refused(missing);
		const { first } = segmentOf(id);
		const holder = yield* holderOf(store, first);
		if (holder !== id) {
			return yield* Effect.fail(
				new ThreadPassed({ flow: id as FlowId, thread: first, holder }),
			);
		}
		const requests = yield* requestsOf(store, facts);
		const withdrawn = requests.filter(isWithdrawn).map((each) => each.id);
		const opening = yield* Effect.try({
			try: () =>
				answerOf(`flow ${name}: migrations["${from}"]`, id, () =>
					chosen.opening({
						id,
						version: from,
						input: started.payload.input,
						facts,
						snapshot: (at = cut) => snapshotOf(shown, at, withdrawn),
					}),
				),
			catch: (error) => new NotMigrated(id, (error as Error).message),
		});
		const { passed } = opening;
		const leftOut = stepsLeft(facts, passed).flatMap((fact) => {
			const entities = entitiesIn(fact);
			return entities.length === 0
				? []
				: [{ step: String(fact.payload.step), entities }];
		});
		const kept = new Set(passed.flatMap(entitiesIn));
		const dropped = leftOut
			.flatMap(({ entities }) => entities)
			.filter((entity) => !kept.has(entity));
		const standing = requests
			.filter(isStanding)
			.map((each) => each.id)
			.filter((each) => !dropped.includes(each));
		const bounds = [...takenBounds([...own, ...passed])];
		const next = nextSegment(id as FlowId);
		const { parent } = started.payload;
		const opened = yield* startOf(`migration of ${id}`, next, {
			flow: name,
			input: opening.input,
			takes: definition.input,
			version,
			from: startedFrom(started.payload.from),
			by: partyIn(started.payload.by),
			cut: startedCut(started.payload.cut),
			listing: listingOf(definition),
			parent: typeof parent === "string" ? parent : undefined,
			bounds: bounds.length === 0 ? undefined : bounds,
			requests: standing.length === 0 ? undefined : standing,
			whose: startWhose(started.payload),
			snapshot: {
				from: id,
				at: startedAt(started),
				...carryOf(own),
				passed,
				open: opening.open.filter(
					({ payload }) =>
						endsOf(passed, payload.name) >= endsOf(facts, payload.name),
				),
			},
		}).pipe(Effect.result);
		const answered = {
			id,
			next,
			from,
			to: version,
			state: life.state === "ended" ? life.how : life.state,
			leftOut,
			...(life.state === "ended" && typeof parent === "string"
				? { told: parent }
				: {}),
		};
		if (opened._tag === "Failure") {
			return {
				...answered,
				problem: {
					reason: `the input it would start with is not one version "${version}" of ${name} takes: ${opened.failure.issues}`,
					next:
						from === version
							? "declare a new version of the flow, and supply it in the transform of a migration to that"
							: `supply it in the transform of migrations["${from}"]`,
				},
				unreached: [],
				applied: false,
			};
		}
		const start = opened.success;
		const { type: kind, ...payload } = JSON.parse(
			JSON.stringify(start),
		) as NewFact;
		const read = yield* replayOver(definition, { store, id: next }, [
			{
				entityId: next,
				seq: 1,
				kind,
				payload: payload as unknown as NewFact,
				recordedAt: new Date(yield* store.clock),
				version: 1,
			},
		]);
		const problem = read.divergence ?? read.holds;
		const applied = apply && problem === undefined;
		if (applied) {
			yield* store.append([
				{ entityId: next, facts: [start], after: 0 },
				{
					entityId: id,
					facts: [
						{
							type: "flow_closed",
							to: next,
							...(by === undefined ? {} : { by }),
							reason: `migrated from version "${from}" to "${version}"`,
						},
					],
					after: rows.reduce((max, row) => Math.max(max, row.seq), 0),
				},
				...(yield* withdrawals(
					store,
					id,
					[
						{
							kind: "step_completed",
							payload: { type: "step_completed", entities: dropped },
						},
					],
					by ?? flowParty(id as FlowId),
					"a migration left out the step that asked",
				)),
			]);
		}
		return {
			...answered,
			...(read.live === undefined ? {} : { live: read.live }),
			...(read.exhausted === undefined ? {} : { exhausted: read.exhausted }),
			...(problem === undefined
				? {}
				: {
						problem: {
							reason: problem,
							next: "correct the migration or the new body",
						},
					}),
			unreached: read.unreached,
			applied,
		};
	});
