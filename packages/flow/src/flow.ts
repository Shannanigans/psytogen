import { isDeepStrictEqual } from "node:util";
import {
	Cause,
	Clock,
	Data,
	Deferred,
	Duration,
	Effect,
	Context as EffectContext,
	Exit,
	Fiber,
	type Latch,
	Option,
	Result,
	Scheduler,
	Schema,
	Semaphore,
} from "effect";
import { failureHanded, failureKept } from "./caught.js";
import {
	EVERY,
	HOLD_ACT_TRIES,
	MESSAGE_WAIT,
	RETRY,
	STEP_TIMEOUT,
} from "./constants.js";
import { type Carry, openedAgain, stepsSpent } from "./cost.js";
import { describeRun, describeTagged, oneLine } from "./describe.js";
import type {
	Calling,
	Engine,
	From,
	InputSchema,
	WaitPayload,
	WaitRule,
} from "./door.js";
import {
	Bill,
	type Billed,
	Caller,
	CallInstant,
	Files,
	FlowContext,
	PricedAt,
	ReactionInput,
	split,
	stage,
	stagedOf,
	unitOfWork,
	Writes,
} from "./door.js";
import { erasureOf } from "./erased.js";
import {
	agentParty,
	BadFlowId,
	endedSignal,
	entityIdBytesOver,
	type FlowId,
	familyBytesOver,
	flowIdOf,
	flowIdProblem,
	flowNameBytesOver,
	flowParty,
	inboxOf,
	isEndedSignal,
	isRequestId,
	MOST_ENTITY_BYTES,
	MOST_FAMILY_BYTES,
	MOST_FLOW_NAME_BYTES,
	nextSegment,
	openedByEnd,
	type PartyId,
	partyIn,
	personIn,
	recipientIn,
	segmentOf,
	segmentsOf,
	shown,
	startIdProblem,
	storableText,
	threaded,
	threadOf,
	unstorable,
	userParty,
} from "./id.js";
import { flowVersionOf, startedVersion } from "./instances.js";
import {
	CLOSED,
	freshNamesOf,
	isCaught,
	isPast,
	type JournalFact,
	type Journalled,
	journalFact,
	type Lifecycle,
	LOST,
	lifecycleOf,
	MONEY,
	namesOf,
	over,
	raiseBounds,
	resumedBounds,
	resumeOf,
	retryAt,
	type Shown,
	takenOf,
	takes,
	wakingNames,
} from "./lifecycle.js";
import { unlessRunning } from "./lock.js";
import type { Migration } from "./migration.js";
import {
	type Bound,
	boundedWords,
	type FileStore,
	nextAfter,
} from "./model.js";
import type { Followers } from "./progress.js";
import { Progress } from "./progress.js";
import { standingRequests } from "./request.js";
import {
	answerRefused,
	isWaitAnswer,
	type Reporting,
	type Rule,
} from "./rule.js";
import {
	type Fixed,
	isName,
	type Keyed,
	keyed,
	POSITION_SEPARATOR,
} from "./separators.js";
import { isCarried, laid, type Snapshot, snapshotIn } from "./snapshot.js";
import { endedAs, type FlowEnd, isOutsideEnd, refusalIn } from "./states.js";
import type {
	Fact,
	ModuleFacts,
	NewFact,
	Staged,
	Store,
	Write,
} from "./store.js";
import {
	FactUnreadable,
	firstOf,
	issuesText,
	readFact,
	StaleWrite,
	StoreError,
	statementRefusal,
	storable,
	visible,
} from "./store.js";
import type { Refusal } from "./tool.js";

export interface Recorded {
	readonly entityId: string;
	readonly facts: ReadonlyArray<NewFact>;
	readonly after?: number | undefined;
	readonly fence?: "fresh" | "new" | "any" | undefined;
	readonly versions?: { readonly [kind: string]: number } | undefined;
	readonly schema?: ModuleFacts<unknown> | undefined;
}

export type Whose = "starter" | `user:${string}` | readonly [];

export interface StepAnswer<A> {
	readonly result: A;
	readonly cost?: StepCost | undefined;
	readonly instructions?: string | null | undefined;
	readonly erased?: ReadonlyArray<string> | undefined;
	readonly reads?: ReadonlyArray<string> | undefined;
	readonly whose?: Whose | undefined;
}

export interface StepCost {
	readonly model: string;
	readonly reason: string;
	readonly answered: string;
	readonly at?: string;
	readonly bound?: Bound;
	readonly input: number;
	readonly output: number;
	readonly cached?: number;
	readonly credits?: number;
	readonly failed?: ReadonlyArray<{
		readonly model: string;
		readonly failure: string;
	}>;
	readonly clamped?: {
		readonly input: number;
		readonly output: number;
		readonly cached?: number;
	};
}

export const RoleRead = EffectContext.Reference<
	{ role?: string | null } | undefined
>("@psytogen/flow/RoleRead", { defaultValue: () => undefined });

export const GivenRole = EffectContext.Reference<
	{ readonly role: string | null } | undefined
>("@psytogen/flow/GivenRole", { defaultValue: () => undefined });

export const GivenGrants = EffectContext.Reference<
	((request: string) => string | null | undefined) | undefined
>("@psytogen/flow/GivenGrants", { defaultValue: () => undefined });

export interface Flow<I, A, E, W extends Waits = Waits> {
	readonly name: string;
	readonly waits: W;
	readonly version: string;
	readonly input: WaitPayload;
	readonly migrations?: Readonly<Record<string, Migration<unknown>>>;
	readonly may?: (input: never) => Gate;
	readonly on?: ReadonlyArray<string>;
	readonly body: (input: I) => Effect.Effect<A, E, Engine>;
}

type Gate = Effect.Effect<unknown, Refusal, Engine | Writes>;

export type Refused<R> = Writes extends R ? Refusal : never;

export interface FlowOptions<I, W extends Waits = Waits> {
	readonly waits?: W | undefined;
	readonly version: string;
	readonly input: InputSchema<I>;
	readonly migrations?:
		| Readonly<Record<string, Migration<NoInfer<I>>>>
		| undefined;
	readonly may?: GateOf<NoInfer<I>> | undefined;
	readonly on?:
		| ([ReactionInput] extends [I] ? ReadonlyArray<string> : never)
		| undefined;
}

type GateOf<I> = {
	may(input: I): Gate;
}["may"];

export type Waits = Readonly<Record<string, WaitRule>>;

export type PayloadOf<R> = R extends {
	readonly payload: infer S extends WaitPayload;
}
	? S["Type"]
	: undefined;

type WaitName<W> = Exclude<keyof W & string, typeof RETRY>;

type TakenOf<W, N extends keyof W> = {
	readonly [K in N]: {
		readonly took: K;
		readonly payload: PayloadOf<W[K]>;
		readonly from?: PartyId | undefined;
	};
}[N];

export interface FlowWaits<W extends Waits> {
	readonly waitFor: {
		<N extends WaitName<W>>(
			name: N,
		): Effect.Effect<PayloadOf<W[N]>, WaitFailure, Engine>;
		<N extends WaitName<W>, O extends WaitName<W> = never>(
			name: N,
			options: Omit<WaitOptions, "or" | "from"> & {
				readonly or?: ReadonlyArray<O>;
				readonly from?: undefined;
			},
		): Effect.Effect<
			TakenOf<W, N | O> | { readonly timedOut: true },
			WaitFailure,
			Engine
		>;
		<N extends WaitName<W>, O extends WaitName<W> = never>(
			name: N,
			options: Omit<WaitOptions, "or"> & { readonly or?: ReadonlyArray<O> },
		): Effect.Effect<
			TakenOf<W, N | O> | { readonly timedOut: true } | ChildEnd,
			WaitFailure,
			Engine
		>;
	};
}

const isRegistry = (
	value: unknown,
	holds: (each: unknown) => boolean,
): boolean => {
	if (typeof value !== "object" || value === null) return false;
	const prototype = Object.getPrototypeOf(value);
	return (
		(prototype === Object.prototype || prototype === null) &&
		Object.values(value).every(holds)
	);
};

export const flow = <I, A, E, W extends Waits = Record<never, never>>(
	name: string,
	body: (input: NoInfer<I>, waits: FlowWaits<W>) => Effect.Effect<A, E, Engine>,
	options: FlowOptions<I, W>,
): Flow<I, A, E, W> => {
	const given: Partial<FlowOptions<I, W>> = options ?? {};
	const waits = { ...given.waits } as W;
	const { input, migrations, may, on } = given;
	const long = flowNameBytesOver(name);
	if (long !== undefined) {
		throw new Error(
			`flow ${shown(name)}: its name is ${long} bytes, and a flow's name takes at most ${MOST_FLOW_NAME_BYTES}; next: name it shorter`,
		);
	}
	const version = flowVersionOf(given.version);
	if (typeof version !== "string") {
		throw new Error(
			`flow ${name}: ${version.problem}; next: give it a string such as "1"`,
		);
	}
	for (const [wait, rule] of Object.entries(waits)) {
		if (!isWaitAnswer(rule?.answer)) {
			throw new Error(
				`flow ${name}: the wait ${wait} is answered by ${JSON.stringify(rule?.answer)}; next: answer it with starter, anyone, signed-in, role:<name> or flow`,
			);
		}
		if (wait === EVERY) {
			throw new Error(
				`flow ${name}: the wait ${EVERY} is the engine's, a delivery's read of a party's inbox; next: name the wait otherwise`,
			);
		}
		if (wait === MESSAGE_WAIT && rule.answer !== "flow") {
			throw new Error(
				`flow ${name}: the wait ${MESSAGE_WAIT} takes the messages sent to the flow's party, admitted by the rule of the service that sends them, and is answered by ${rule.answer}; next: answer it flow, or name the wait otherwise`,
			);
		}
		if (rule.payload !== undefined && wait === RETRY) {
			throw new Error(
				`flow ${name}: the wait retry is the engine's and takes no payload; next: list it as { answer } alone`,
			);
		}
		if (rule.payload !== undefined && !Schema.isSchema(rule.payload)) {
			throw new Error(
				`flow ${name}: the payload of the wait ${wait} is no schema; next: give it one, such as Schema.Struct({ … }), or none for a wait that takes no payload`,
			);
		}
	}
	if (!Schema.isSchema(input)) {
		throw new Error(
			`flow ${name}: its input is no schema; next: give input the schema of what the body takes, such as Schema.Struct({ id: Schema.String }), or Schema.Null for a flow that takes nothing`,
		);
	}
	if (migrations !== undefined) {
		if (
			!isRegistry(
				migrations,
				(each) =>
					typeof (each as Partial<Migration<unknown>> | null)?.opening ===
					"function",
			)
		) {
			throw new Error(
				`flow ${name}: migrations must be an object of migrations, one per recorded version; next: migrations: { "<old version>": migration({ transform: (snapshot) => ({ ...snapshot, input }) }) }`,
			);
		}
		if (Object.hasOwn(migrations, version)) {
			throw new Error(
				`flow ${name}: migrations names its own version "${version}"; next: name the versions it migrates from`,
			);
		}
	}
	if (may !== undefined && typeof may !== "function") {
		throw new Error(
			`flow ${name}: may must be a function; next: may: (input) => an effect that fails a refusal`,
		);
	}
	if (
		on !== undefined &&
		(!Array.isArray(on) ||
			on.length === 0 ||
			on.some((kind) => typeof kind !== "string" || kind === "") ||
			new Set(on).size !== on.length)
	) {
		throw new Error(
			`flow ${name}: on must list the kinds of fact that start it, each a non-empty string once; next: on: ["<kind>"]`,
		);
	}
	if (on !== undefined && (input as unknown) !== ReactionInput) {
		throw new Error(
			`flow ${name}: it lists on, so its input is the fact that starts it; next: input: ReactionInput`,
		);
	}
	return {
		name,
		waits: Object.freeze(waits),
		version,
		input,
		...(migrations === undefined
			? {}
			: { migrations: Object.freeze({ ...migrations }) }),
		...(may === undefined ? {} : { may }),
		...(on === undefined ? {} : { on: Object.freeze([...on]) }),
		body: (input) => body(input, TYPED as FlowWaits<W>),
	};
};

type Context = FlowContext["Service"];

export class Waiting extends Data.TaggedError("Waiting")<{
	readonly id: string;
	readonly name: string;
}> {}

export class StepFailed extends Data.TaggedError("StepFailed")<{
	readonly step: string;
	readonly attempts: number;
	readonly error: string;
}> {
	override get message(): string {
		const made =
			this.attempts === 1 ? "1 attempt" : `${this.attempts} attempts`;
		return `step "${this.step}" failed after ${made}: ${nextAfter(
			this.error,
			"signal retry to give the step its attempts afresh where a worker held the flow, or, where the step's final: true ended it, bring it back at this step with psytogen migrate and its id, or start the work again under another id",
			"correct what made it fail",
		)}`;
	}
}

export class Spent extends Data.TaggedError("Spent")<{
	readonly step: string;
	readonly spent: number;
	readonly budget: number;
	readonly unpriced?: string;
}> {
	override get message(): string {
		if (this.unpriced !== undefined) {
			return `ask ${this.step}: a call of ${this.unpriced} its budget of ${this.budget} counts is recorded with no price, so the model was not called; next: mend the rate its adapter gives and run psytogen reprice, then, where a worker held the flow, signal retry`;
		}
		return `ask ${this.step}: ${this.spent} credits spent of a budget of ${this.budget}, the flow's or the ask's own, so the model was not called; next: give the flow or the ask a larger budget, or, where a worker held the flow, signal retry to begin its spend again`;
	}
}

export class LastAttempt extends Data.TaggedError("LastAttempt")<{
	readonly error: string;
}> {
	override get message(): string {
		return oneLine(boundedWords(this.error));
	}
}

export class GuardRefused extends Data.TaggedError("GuardRefused")<{
	readonly name: string;
	readonly reason: string;
	readonly timedOut?: true;
}> {
	override get message(): string {
		return this.timedOut === true
			? `guard "${this.name}" was refused: no verdict came before its deadline, its pause's reason ${nextAfter(this.reason, "start the work again under another id and answer its pause in time, or give the guard a longer within")}`
			: `guard "${this.name}" was refused: ${nextAfter(this.reason, "start the work again under another id if it should still be done")}`;
	}
}

export class StepRefused extends Data.TaggedError("StepRefused")<{
	readonly flow: string;
	readonly step: string;
	readonly reason: string;
	readonly next: string;
}> {
	override get message(): string {
		return `step "${this.step}" of ${this.flow} was refused: ${this.reason}; next: ${this.next}`;
	}
}

export class FlowFailed extends Data.TaggedError("FlowFailed")<{
	readonly id: string;
	readonly error: string;
}> {
	override get message(): string {
		return this.error;
	}
}

export class UnlistedWait extends Data.TaggedError("UnlistedWait")<{
	readonly flow: string;
	readonly name: string;
}> {
	override get message(): string {
		return `wait "${this.name}" is not listed in ${this.flow}'s waits; next: list it with who may answer it`;
	}
}

export class ReservedWait extends Data.TaggedError("ReservedWait")<{
	readonly flow: string;
	readonly name: string;
}> {
	override get message(): string {
		return `wait "${this.name}" is reserved in ${this.flow}: a signal of it resumes a held flow; next: name the wait otherwise`;
	}
}

export class RepeatedStep extends Data.TaggedError("RepeatedStep")<{
	readonly flow: string;
	readonly step: string;
}> {
	override get message(): string {
		return `step "${this.step}" is called twice in one pass of ${this.flow}, and the two would share one answer (a guard's check is the step of its name); next: give each step a name of its own, or a key`;
	}
}

export class UnfixedName extends Data.TaggedError("UnfixedName")<{
	readonly flow: string;
	readonly what: string;
}> {
	override get message(): string {
		return `the name of a ${this.what} of ${this.flow} is not letters alone, and is not told here since it may be a person's words; next: write the name out in the code, in letters alone, and give what varies as its key`;
	}
}

export class WaitsOverlap extends Data.TaggedError("WaitsOverlap")<{
	readonly flow: string;
	readonly first: string;
	readonly second: string;
}> {
	override get message(): string {
		return `waits "${this.first}" and "${this.second}" are open at once in ${this.flow}: a flow waits on one thing at a time; next: write waitFor("<name>", { within }) or guard("<name>", check, { within }) for a deadline, or waitFor("<name>", { or: ["<other>"] }) for another signal`;
	}
}

export class WaitForked extends Data.TaggedError("WaitForked")<{
	readonly flow: string;
	readonly what: "wait" | "guard";
	readonly name: string;
}> {
	override get message(): string {
		return `${this.what} "${this.name}" of ${this.flow} is not run by the body itself: Effect.timeout, Effect.race, Effect.all with concurrency or a fork is around it, and would leave it behind when the other side ends; next: write waitFor("<name>", { within }) or guard("<name>", check, { within }) for a deadline, or waitFor("<name>", { or: ["<other>"] }) for another signal`;
	}
}

export class LeftBehind extends Data.TaggedError("LeftBehind")<{
	readonly flow: string;
	readonly what: "wait" | "step";
	readonly name: string;
	readonly at: string;
}> {
	override get message(): string {
		return this.what === "step"
			? `step "${this.name}" of ${this.flow} was interrupted while it ran and the body went on to ${this.at}: Effect.timeout or a race around a step, or Effect.all with concurrency whose other effect failed, leaves the step with no answer; next: give the step its own deadline, step("<name>", effect, { timeout }), and let a failure of one step fail the others' run`
			: `wait "${this.name}" of ${this.flow} has not ended and the body went on to ${this.at}: a wait ends its run until it is answered, and the body caught that; next: let the wait's Waiting fail the run, catching only the errors the body means to handle`;
	}
}

export class VersionDiffers extends Data.TaggedError("VersionDiffers")<{
	readonly id: string;
	readonly flow: string;
	readonly recorded: string;
	readonly running: string;
}> {
	override get message(): string {
		return `${this.id} was started at version "${this.recorded}" of ${this.flow}, and this is version "${this.running}"; next: state migrations["${this.recorded}"] on version "${this.running}" and carry it on from the step it stands at (psytogen migrate <flow id> --apply, migrate in code), run version "${this.recorded}" to finish it, or end it (psytogen end <flow id> --reason <text>, endFlow in code)`;
	}
}

export class DefinitionDiffers extends Data.TaggedError("DefinitionDiffers")<{
	readonly step: string;
	readonly tool: string;
	readonly reason: "not offered" | "input refused" | "no request";
}> {
	override get message(): string {
		return this.reason === "no request"
			? `ask ${this.step} is given no request, and a call of ${this.tool} is marked approval: true, by its tool or its recorded choice; next: give the ask request, answering whom such a call is put to, then signal retry`
			: `the definition no longer honours a recorded choice (${this.step}: ${this.tool}, ${this.reason}); next: run the definition the choice was recorded under, then signal retry`;
	}
}

export class ThreadPassed extends Data.TaggedError("ThreadPassed")<{
	readonly flow: string;
	readonly thread: string;
	readonly holder: string;
}> {
	override get message(): string {
		return `${this.flow} no longer holds the thread ${this.thread}: ${this.holder} does; next: call continueAs once, as the body's last step`;
	}
}

export class TakenId extends Data.TaggedError("TakenId")<{
	readonly flow: string;
	readonly step: string;
	readonly entityId: string;
}> {
	override get message(): string {
		return `step "${this.step}" of ${this.flow} writes ${this.entityId} as new, and another entity holds it; next: start it at an id no entity holds`;
	}
}

export class StepTimedOut extends Data.TaggedError("StepTimedOut")<{
	readonly flow: string;
	readonly step: string;
	readonly after: number;
}> {
	override get message(): string {
		return `step "${this.step}" of ${this.flow} did not answer within ${this.after} ms; next: give it a longer timeout, or make its effect answer sooner`;
	}
}

export class Conflicted extends Data.TaggedClass("Conflicted")<{
	readonly entityId: string;
	readonly seq: number;
}> {}

export const describeError = (error: unknown): string =>
	storableText(
		isMistake(error) ||
			error instanceof ThreadPassed ||
			error instanceof StepRefused ||
			error instanceof StepFailed ||
			error instanceof GuardRefused ||
			error instanceof FactUnreadable
			? error.message
			: describeTagged(error),
	);

export class NoSuchWait extends Data.TaggedError("NoSuchWait")<{
	readonly flow: string;
	readonly name: string;
}> {
	get reason(): string {
		return `no wait "${this.name}" on ${this.flow}`;
	}
	get next(): string {
		return "name a wait the flow lists in its waits";
	}
	override get message(): string {
		return `${this.reason}; next: ${this.next}`;
	}
}

export class PayloadRefused extends Data.TaggedError("PayloadRefused")<{
	readonly flow: string;
	readonly name: string;
	readonly issues: string;
}> {
	override get message(): string {
		return `the wait "${this.name}" of ${this.flow} does not read the payload: ${this.issues}; next: send a payload its schema reads`;
	}
}

export class PayloadUnread extends Data.TaggedError("PayloadUnread")<{
	readonly flow: string;
	readonly name: string;
	readonly signal: number;
	readonly issues: string;
}> {
	override get message(): string {
		return `the signal ${this.signal} the wait "${this.name}" of ${this.flow} took does not read by its schema: ${this.issues}; next: give the wait a schema that reads it and signal retry, or end the flow`;
	}
}

const readPayload = (
	schema: WaitPayload | undefined,
	payload: unknown,
): { readonly value: unknown } | { readonly issues: string } => {
	if (schema === undefined) {
		return payload === undefined || payload === null
			? { value: undefined }
			: { issues: "the wait takes no payload, null or none" };
	}
	const read = Schema.decodeUnknownResult(schema, { errors: "all" })(
		storable(payload),
	);
	return read._tag === "Success"
		? { value: read.success }
		: { issues: issuesText(read.failure.issue) };
};

export class InputRefused extends Data.TaggedError("InputRefused")<
	{
		readonly id: string;
		readonly flow: string;
		readonly issues: string;
	} & Refusal
> {
	override get message(): string {
		return `${this.reason}; next: ${this.next}`;
	}
}

export class NotAdmitted extends Data.TaggedError("NotAdmitted")<
	{
		readonly id: string;
		readonly flow: string;
		readonly name: string;
	} & Refusal
> {
	override get message(): string {
		return `${this.reason}; next: ${this.next}`;
	}
}

export class FlowEnded extends Data.TaggedError("FlowEnded")<{
	readonly id: string;
	readonly flow: string;
	readonly end: FlowEnd;
}> {
	override get message(): string {
		return `${this.id} has ${this.end}: no wait of it will take a signal, so none is recorded; next: signal a flow that has not ended`;
	}
}

export class NotEnded extends Data.TaggedError("NotEnded")<{
	readonly id: string;
	readonly reason: string;
}> {
	override get message(): string {
		return `${this.id} is not ended: ${this.reason}`;
	}
}

export class NoSuchFlow extends Data.TaggedError("NoSuchFlow")<{
	readonly id: string;
	readonly flow: string;
}> {
	override get message(): string {
		return `${this.id} holds no flow_started of ${this.flow}: a signal answers a flow that was started, so none is recorded; next: start the flow, then signal it`;
	}
}

export class KeyReused extends Data.TaggedError("KeyReused")<{
	readonly id: string;
	readonly flow?: string | undefined;
	readonly key: string;
}> {
	override get message(): string {
		return `${this.id}'s inbox records the key "${this.key}" for another message, so none is recorded; next: give each message a key of its own`;
	}
}

type Sent = {
	readonly name?: unknown;
	readonly payload?: unknown;
	readonly from?: unknown;
	readonly [key: string]: unknown;
};

export const sameMessage = (
	{ payload: recorded, erased }: { payload: Sent; erased?: Date },
	name: string,
	payload: unknown,
	from: PartyId | undefined,
): boolean =>
	recorded.name === name &&
	recorded.from === from &&
	(erased !== undefined ||
		isDeepStrictEqual(recorded.payload, storable({ payload }).payload));

export const partyOf = (caller: Calling): PartyId | undefined =>
	caller.user !== undefined
		? userParty(caller.user.id)
		: caller.agent?.acts === "itself"
			? agentParty(caller.agent.id)
			: undefined;

export const knownAs = (caller: Calling): PartyId | undefined =>
	caller.outside ?? partyOf(caller);

export const senderOf = (caller: Calling): PartyId | undefined =>
	caller.agent !== undefined
		? agentParty(caller.agent.id)
		: caller.flow !== undefined
			? flowParty(caller.flow)
			: knownAs(caller);

const holderIn = (facts: ReadonlyArray<Fact>, id: string): string => {
	const held = visible(facts).findLast(
		(fact) =>
			fact.kind === "thread_held" && typeof fact.payload.flow === "string",
	)?.payload.flow;
	return typeof held === "string" ? held : id;
};

export const holderOf = (
	store: Pick<Store, "load" | "current">,
	id: string,
): Effect.Effect<string, StoreError> =>
	Effect.flatMap(handedTo(store, segmentOf(id).first), (holder) =>
		currentSegment(store, holder === segmentOf(id).first ? id : holder),
	);

export const currentSegment = (
	store: Pick<Store, "current">,
	id: string,
): Effect.Effect<string, StoreError> => {
	const { first, n } = segmentOf(id);
	return Effect.map(store.current(first), (current) =>
		current === undefined || segmentOf(current).n < n ? id : current,
	);
};

/** A store's failure is not tried again: whether it wrote is unknown. */
const onCurrent = <A, E, R>(
	store: Pick<Store, "current" | "instance">,
	id: string,
	act: (segment: string) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | StoreError, R> => {
	const on = (segment: string): Effect.Effect<A, E | StoreError, R> =>
		Effect.catch(act(segment), (error) =>
			Effect.gen(function* () {
				if (error instanceof StoreError) return yield* Effect.fail(error);
				const now = yield* currentSegment(store, id);
				const closed =
					now !== segment && (yield* store.instance(segment))?.state === CLOSED;
				return yield* closed ? on(now) : Effect.fail(error);
			}),
		);
	return Effect.flatMap(currentSegment(store, id), on);
};

const handedTo = (
	store: Pick<Store, "load">,
	id: string,
): Effect.Effect<string, StoreError> =>
	Effect.gen(function* () {
		const read: Array<string> = [id];
		let current = id;
		for (;;) {
			const next = holderIn(yield* store.load(threadOf(current)), current);
			if (next === current) return current;
			if (read.includes(next)) {
				return yield* Effect.die(
					new Error(
						`holderOf: ${id}'s thread leads in a circle: ${[...read, next].join(" → ")}`,
					),
				);
			}
			read.push(next);
			current = next;
		}
	});

export function signal(
	store: Store,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	options?: { readonly key?: undefined },
): Effect.Effect<
	Fact,
	| NoSuchWait
	| NotAdmitted
	| PayloadRefused
	| NoSuchFlow
	| FlowEnded
	| StoreError,
	Caller
>;
export function signal(
	store: Store,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	options: { readonly key?: string | undefined },
): Effect.Effect<
	Fact,
	| NoSuchWait
	| NotAdmitted
	| PayloadRefused
	| NoSuchFlow
	| FlowEnded
	| KeyReused
	| StoreError,
	Caller
>;
export function signal(
	store: Store,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	options: { readonly key?: string | undefined } = {},
): Effect.Effect<
	Fact,
	| NoSuchWait
	| NotAdmitted
	| PayloadRefused
	| NoSuchFlow
	| FlowEnded
	| KeyReused
	| StoreError,
	Caller
> {
	return onCurrent(store, flowId, (segment) =>
		signalled(store, definition, segment, name, payload, options),
	);
}

const signalled = (
	store: Store,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	{ key }: { readonly key?: string | undefined },
) =>
	Effect.gen(function* () {
		const caller = yield* Caller;
		const from = senderOf(caller);
		const inbox = yield* signalAdmitted(
			store,
			definition,
			flowId,
			name,
			payload,
			caller,
		);
		for (;;) {
			const read = yield* signalRead(store, definition, flowId, name, payload, {
				from,
				key,
			});
			if (read.recorded !== undefined) return read.recorded;
			const written = yield* store
				.append(
					[
						{
							entityId: inbox,
							facts: [messageFact(inbox, name, payload, from, key)],
							after: read.after,
						},
						...journalFence(flowId, read.head),
					],
					{ caller },
				)
				.pipe(
					Effect.catchIf(
						(error): error is StaleWrite => error instanceof StaleWrite,
						() => Effect.succeed(undefined),
					),
				);
			const [fact] = written ?? [];
			if (fact !== undefined) return fact;
		}
	});

export const messageFact = (
	at: string,
	name: string,
	payload: unknown,
	from: PartyId | undefined,
	key: string | undefined,
): NewFact =>
	make(
		{
			type: "message_received",
			name,
			payload,
			...(from === undefined ? {} : { from }),
			...(key === undefined ? {} : { key }),
		},
		at,
	);

/** Who may answer comes before whether the flow was started, so that a refused caller learns nothing of it. */
const signalAdmitted = (
	store: Pick<Store, "instance">,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	caller: Calling | Reporting,
	admits?: Rule<{ readonly starter: string | undefined }>,
): Effect.Effect<
	string,
	NoSuchWait | NotAdmitted | PayloadRefused | NoSuchFlow | StoreError
> =>
	Effect.gen(function* () {
		const rule = Object.hasOwn(definition.waits, name)
			? definition.waits[name]
			: undefined;
		if (rule === undefined) {
			return yield* Effect.fail(
				new NoSuchWait({ flow: definition.name, name }),
			);
		}
		const row = yield* store.instance(flowId);
		const started = row?.flow === definition.name ? row : undefined;
		const refused = answerRefused(
			{ flow: definition.name, name, answer: rule.answer },
			caller,
			started?.by,
			admits,
		);
		if (refused !== undefined) {
			return yield* Effect.fail(
				new NotAdmitted({
					id: flowId,
					flow: definition.name,
					name,
					...refused,
				}),
			);
		}
		const read =
			name === RETRY ? undefined : readPayload(rule.payload, payload);
		if (read !== undefined && "issues" in read) {
			return yield* Effect.fail(
				new PayloadRefused({
					flow: definition.name,
					name,
					issues: read.issues,
				}),
			);
		}
		if (started === undefined) {
			return yield* Effect.fail(
				new NoSuchFlow({ id: flowId, flow: definition.name }),
			);
		}
		return inboxOf(flowId);
	});

/**
 * Each head is read before what it fences, the inbox's before the key, the journal's before the row:
 * what lands between makes the write stale.
 */
const signalRead = (
	store: Pick<Store, "keyed" | "highest" | "instance" | "rows" | "named">,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	options: {
		readonly from?: PartyId | undefined;
		readonly key?: string | undefined;
	},
): Effect.Effect<
	{
		readonly recorded?: Fact;
		readonly after: number;
		readonly head?: number | undefined;
	},
	FlowEnded | KeyReused | NotAdmitted | StoreError
> =>
	Effect.gen(function* () {
		const { from, key } = options;
		const held = key === undefined ? undefined : unstorable(key);
		if (held !== undefined) {
			return yield* Effect.die(
				new Error(
					`signal: the key ${JSON.stringify(key)} holds ${held}, which the store cannot hold; next: give a key without it`,
				),
			);
		}
		const inbox = inboxOf(flowId);
		const after = yield* store.highest(inbox);
		if (key !== undefined) {
			const recorded = yield* store.keyed(inbox, key);
			if (recorded !== undefined) {
				if (sameMessage(recorded, name, payload, from)) {
					return { recorded, after: recorded.seq };
				}
				return yield* Effect.fail(
					new KeyReused({ id: flowId, flow: definition.name, key }),
				);
			}
		}
		const head = name === RETRY ? yield* store.highest(flowId) : undefined;
		const holdRow =
			name === RETRY ? (yield* store.rows([flowId]))[0] : undefined;
		const row = name === RETRY ? holdRow : yield* store.instance(flowId);
		const end = row === undefined ? undefined : endedAs(row.state);
		if (end !== undefined) {
			return yield* Effect.fail(
				new FlowEnded({ id: flowId, flow: definition.name, end }),
			);
		}
		if (holdRow === undefined) return { after };
		const standing = yield* withResume(store, flowId, holdRow.life);
		if (standing.state !== "held") {
			return yield* Effect.fail(
				new NotAdmitted({
					id: flowId,
					flow: definition.name,
					name,
					reason:
						standing.state === "resumed"
							? `${flowId} is resumed already, by the retry at its inbox's seq ${standing.retry.seq}`
							: `${flowId} is not held (${holdRow.state})`,
					next: "send retry once the flow is held: a retry resumes a held flow",
					kind: "conflict",
				}),
			);
		}
		return { after, head };
	});

const withResume = <F extends Shown>(
	store: Pick<Store, "named">,
	id: string,
	life: Journalled<F>,
): Effect.Effect<Lifecycle<F, Fact>, StoreError> =>
	life.state !== "held"
		? Effect.succeed(life)
		: Effect.map(
				firstOf(
					store,
					inboxOf(id),
					wakingNames(life, new Map()),
					(fact) => resumeOf(life, [fact]).state === "resumed",
				),
				(retry) => resumeOf(life, retry === undefined ? [] : [retry]),
			);

const journalFence = (
	flowId: string,
	head: number | undefined,
): ReadonlyArray<Write> =>
	head === undefined ? [] : [{ entityId: flowId, facts: [], after: head }];

export const signalStaged = (
	store: Pick<
		Store,
		"current" | "keyed" | "highest" | "instance" | "rows" | "named"
	>,
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	id: string,
	name: string,
	payload: unknown,
	options: {
		readonly key?: string | undefined;
		readonly admits?: Rule<{ readonly starter: string | undefined }>;
	},
	caller: Calling | Reporting,
): Effect.Effect<
	{ readonly recorded: Fact } | { readonly writes: ReadonlyArray<Recorded> },
	| NoSuchWait
	| NotAdmitted
	| PayloadRefused
	| NoSuchFlow
	| FlowEnded
	| KeyReused
	| StoreError
> =>
	onCurrent(store, id, (flowId) =>
		Effect.gen(function* () {
			const { key } = options;
			const from =
				"report" in caller ? flowParty(caller.report) : senderOf(caller);
			const inbox = yield* signalAdmitted(
				store,
				definition,
				flowId,
				name,
				payload,
				caller,
				options.admits,
			);
			const read = yield* signalRead(store, definition, flowId, name, payload, {
				from,
				key,
			});
			if (read.recorded !== undefined) return { recorded: read.recorded };
			const facts = [messageFact(inbox, name, payload, from, key)];
			return {
				writes:
					key === undefined && read.head === undefined
						? [{ entityId: inbox, facts, fence: "any" }]
						: [
								{ entityId: inbox, facts, after: read.after },
								...journalFence(flowId, read.head),
							],
			};
		}),
	);

export const listingOf = (
	definition: Flow<never, unknown, unknown> | undefined,
): "full" | undefined =>
	(definition as { readonly listing?: unknown } | undefined)?.listing === "full"
		? "full"
		: undefined;

export interface Start {
	readonly flow: string;
	readonly input: unknown;
	readonly takes: WaitPayload;
	readonly version: string;
	readonly from?: From | undefined;
	readonly by?: PartyId | undefined;
	readonly cut?: ReadonlyArray<string> | undefined;
	readonly listing?: "full" | undefined;
	readonly parent?: string | undefined;
	readonly bounds?: ReadonlyArray<readonly [string, number]> | undefined;
	readonly requests?: ReadonlyArray<string> | undefined;
	readonly whose?: ReadonlyArray<string> | undefined;
	readonly handed?: Carry | undefined;
	readonly snapshot?: Snapshot | undefined;
}

/** What `writesFor` lets a step write of the engine's own facts: export none of their makers from the package. */
const made = new WeakMap<NewFact, string>();

const make = (fact: NewFact, at: string): NewFact => {
	Object.freeze(fact);
	made.set(fact, at);
	return fact;
};

export const readingFact = (at: string, upTo: number): NewFact =>
	make({ type: "delivered", upTo }, at);

export const requestFact = (at: string, fact: NewFact): NewFact =>
	make({ ...fact }, at);

export const startOf = (
	of: string,
	at: string,
	start: Start,
): Effect.Effect<NewFact, InputRefused> =>
	Effect.suspend(() => {
		const fact = startFact(of, at, start);
		const read = Schema.decodeUnknownResult(Schema.toType(start.takes), {
			errors: "all",
		})(storable(start.input));
		if (read._tag === "Success") return Effect.succeed(fact);
		const issues = issuesText(read.failure.issue);
		return Effect.fail(
			new InputRefused({
				id: at,
				flow: start.flow,
				issues,
				reason: `the input ${at} would start with is not one ${start.flow} takes: ${issues}`,
				next: "start it with an input the flow's schema reads",
				kind: "invalid",
			}),
		);
	});

const startFact = (of: string, at: string, start: Start): NewFact => {
	const version = flowVersionOf(start.version);
	if (typeof version !== "string") {
		throw new Error(
			`${of}: ${version.problem}; next: give it the flow's version, such as "1"`,
		);
	}
	if (start.by !== undefined && partyIn(start.by) === undefined) {
		throw new Error(
			`${of}: by ${JSON.stringify(start.by)} is no party id; next: give the starter's party, partyOf(caller) or userParty(<the session's id>)`,
		);
	}
	return make(
		{
			type: "flow_started",
			flow: start.flow,
			input: start.input,
			version,
			...(start.from === undefined ? {} : { from: start.from }),
			...(start.by === undefined ? {} : { by: start.by }),
			...(start.cut === undefined ? {} : { cut: start.cut }),
			...(start.listing === undefined ? {} : { listing: start.listing }),
			...(start.parent === undefined ? {} : { parent: start.parent }),
			...(start.bounds === undefined ? {} : { bounds: start.bounds }),
			...(start.requests === undefined ? {} : { requests: start.requests }),
			...(start.whose === undefined ? {} : { whose: start.whose }),
			...(start.handed === undefined ? {} : { handed: start.handed }),
			...(start.snapshot === undefined ? {} : { snapshot: start.snapshot }),
		},
		at,
	);
};

export const startedByItsFacts = (of: string, flow: string): string =>
	`${of}: flow ${flow} lists on, so the facts of those kinds start it and nothing else does; next: write a fact of one of its kinds, or start a flow that lists no on`;

export const started = <I, A, E>(
	definition: Flow<I, A, E>,
	id: string,
	input: I,
	options: {
		readonly by?: PartyId | undefined;
		readonly from?: From | undefined;
		readonly cut?: ReadonlyArray<string> | undefined;
	} = {},
): Effect.Effect<void, never, Writes> =>
	Effect.suspend(() => {
		const reason = flowIdProblem(id);
		if (reason !== undefined) return Effect.die(new BadFlowId({ id, reason }));
		if (definition.on !== undefined) {
			return Effect.die(
				new Error(startedByItsFacts(`started ${id}`, definition.name)),
			);
		}
		return startOf(`started ${id}`, id, {
			flow: definition.name,
			input,
			takes: definition.input,
			version: definition.version,
			from: options.from,
			by: options.by,
			cut: options.cut,
			listing: listingOf(definition),
		}).pipe(
			Effect.orDie,
			Effect.flatMap((fact) =>
				stage({ entityId: id, fence: "new", facts: [fact] }),
			),
		);
	});

const toParent = (
	store: Pick<Store, "load">,
	parent: string,
	name: string,
	payload: unknown,
	from: PartyId,
): Effect.Effect<Recorded, StoreError> =>
	Effect.gen(function* () {
		const entityId = inboxOf(yield* handedTo(store, segmentOf(parent).first));
		return {
			entityId,
			fence: "any",
			facts: [messageFact(entityId, name, payload, from, undefined)],
		};
	});

export const reportTo = (
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	to: string,
	name: string,
	payload: unknown,
): Effect.Effect<
	void,
	NoSuchWait | NotAdmitted | PayloadRefused | NoSuchFlow | FlowEnded,
	Engine | Writes
> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const { store } = context;
		const parent = parentOf(context);
		const thread = segmentOf(to).first;
		const read = yield* Effect.gen(function* () {
			const under = (yield* store.instance(thread))?.parent;
			return yield* signalStaged(
				store,
				definition,
				yield* handedTo(store, thread),
				name,
				payload,
				{},
				{
					report: segmentOf(context.id).first,
					parent:
						typeof parent === "string" ? segmentOf(parent).first : undefined,
					to: thread,
					toParent: under === undefined ? undefined : segmentOf(under).first,
				},
			);
		}).pipe(
			Effect.catchTag("StoreError", (error) => Effect.die(error)),
			Effect.catchTag("KeyReused", (error) => Effect.die(error)),
		);
		if ("writes" in read) for (const write of read.writes) yield* stage(write);
	});

export const endWrites = (
	store: Pick<Store, "load">,
	id: string,
	parent: unknown,
	end: ChildEnd,
): Effect.Effect<ReadonlyArray<Write>, StoreError> =>
	typeof parent !== "string"
		? Effect.succeed([])
		: Effect.gen(function* () {
				const first = segmentOf(id).first;
				const told = yield* toParent(
					store,
					parent,
					endedSignal(first),
					end,
					flowParty(first),
				);
				return told.entityId === inboxOf(id)
					? []
					: yield* writesFor(`the end of ${id}`, [told], undefined, store);
			});

export const withdrawal = (
	request: string,
	head: number,
	by: string,
	reason: string,
): Write => ({
	entityId: request,
	facts: [requestFact(request, { type: "request_withdrawn", by, reason })],
	after: head,
});

export const withdrawals = (
	store: Pick<Store, "load">,
	id: string,
	facts: ReadonlyArray<{ readonly kind: string; readonly payload: NewFact }>,
	by: string,
	reason: string,
): Effect.Effect<ReadonlyArray<Write>, StoreError> =>
	Effect.map(standingRequests(store, facts), (standing) =>
		standing.map(({ id: request, request: { head } }) =>
			withdrawal(request, head, by, `${reason}, ${id}`),
		),
	);

const standingStale = (failure: unknown): boolean =>
	failure instanceof StaleWrite && isRequestId(failure.entityId);

const recordEnd = (
	facts: ReadonlyArray<NewFact>,
	told: ReadonlyArray<Write>,
	reason: string,
): Effect.Effect<ReadonlyArray<JournalFact>, StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const withdrawn = yield* withdrawals(
			context.store,
			context.id,
			context.journal.facts,
			flowParty(context.id),
			reason,
		);
		return yield* record(facts, [...told, ...withdrawn]);
	}).pipe(Effect.retry({ times: HOLD_ACT_TRIES - 1, while: standingStale }));

export const continueAs = (
	input: unknown,
	{
		whose,
		handing,
	}: {
		readonly whose?: ReadonlyArray<string> | undefined;
		readonly handing?: Readonly<Record<string, number>> | undefined;
	} = {},
): Effect.Effect<
	StepAnswer<string>,
	ThreadPassed | StoreError,
	Engine | Writes
> =>
	Effect.gen(function* () {
		const { id, flow, takes, version, from, by, cut, journal, store } =
			yield* FlowContext;
		const { first } = segmentOf(id);
		const thread = threadOf(first);
		const holder = holderIn(yield* store.load(thread), first);
		if (holder !== first) {
			return yield* Effect.fail(new ThreadPassed({ flow: id, thread, holder }));
		}
		const started = find(journal.facts, "flow_started")?.payload;
		const parent = started?.parent;
		const next = nextSegment(id);
		const bounds = [...takenBounds(journal.facts)];
		const opening = stagedOf(yield* Writes).flatMap((write) =>
			"entityId" in write &&
			isRequestId(write.entityId) &&
			write.facts.some((fact) => fact.type === "request_opened")
				? [write.entityId]
				: [],
		);
		const requests = [
			...new Set([
				...(yield* Effect.orDie(standingRequests(store, journal.facts))).map(
					({ id }) => id,
				),
				...opening,
			]),
		];
		const opened = yield* Effect.orDie(
			startOf(`close of ${id}`, next, {
				flow,
				input,
				takes,
				version,
				from,
				by,
				cut,
				listing: started?.listing === "full" ? "full" : undefined,
				parent: typeof parent === "string" ? parent : undefined,
				bounds: bounds.length === 0 ? undefined : bounds,
				requests: requests.length === 0 ? undefined : requests,
				whose,
				handed:
					handing === undefined
						? undefined
						: { spent: 0, spentBy: stepsSpent(journal.facts, handing) },
			}),
		);
		yield* stage({ entityId: next, fence: "new", facts: [opened] });
		return { result: next };
	});

const stopsAtAnEnd = (
	store: Store,
	asked: string,
	current: string,
): Effect.Effect<void, NotEnded | StoreError> =>
	Effect.gen(function* () {
		if (asked === current) return;
		const before = segmentsOf(current).slice(segmentOf(asked).n - 1, -1);
		const rows = yield* store.rows(before);
		for (const { id, life } of rows.toSorted((a, b) => a.segment - b.segment)) {
			if (!over(life) || life.how !== "ended") continue;
			const { seq } = life.end;
			const [end] = yield* store.load(id, { after: seq - 1, upTo: seq });
			const by = end?.payload.by;
			const who = typeof by === "string" ? `by ${by} ` : "";
			return yield* Effect.fail(
				new NotEnded({
					id,
					reason: `it was ended already, ${who}at ${life.end.recordedAt.toISOString()}, and its thread goes on as ${current}; next: give that id to end that one`,
				}),
			);
		}
	});

export const endFlow = (
	store: Store,
	id: string,
	options: { readonly by?: PartyId | undefined; readonly reason: string },
): Effect.Effect<Fact, NotEnded | StaleWrite | StoreError> =>
	onCurrent(store, id, (segment) =>
		Effect.andThen(
			stopsAtAnEnd(store, id, segment),
			unlessRunning(
				store,
				segment,
				endedOutside(store, segment, options),
				() =>
					new NotEnded({
						id: segment,
						reason: "it is running now; next: end it again",
					}),
			),
		),
	);

const endedOutside = (
	store: Store,
	id: string,
	options: { readonly by?: PartyId | undefined; readonly reason: string },
): Effect.Effect<Fact, NotEnded | StaleWrite | StoreError> =>
	Effect.gen(function* () {
		const { by, reason } = options ?? {};
		if (typeof reason !== "string" || reason === "") {
			return yield* Effect.die(
				new Error("endFlow: reason must be a non-empty string"),
			);
		}
		if (by !== undefined && partyIn(by) === undefined) {
			return yield* Effect.die(
				new Error(
					`endFlow: by ${JSON.stringify(by)} is no party id; next: name who ended it as <kind>:<name>, such as user:<id>, or give none`,
				),
			);
		}
		const [row] = yield* store.rows([id]);
		if (row === undefined) {
			return yield* Effect.fail(
				new NotEnded({
					id,
					reason: "no flow is recorded there; next: give a flow instance's id",
				}),
			);
		}
		if (over(row.life)) {
			return yield* Effect.fail(
				new NotEnded({
					id,
					reason: `it is over already (${row.state}); next: end one that is not`,
				}),
			);
		}
		const error =
			by === undefined ? `ended: ${reason}` : `ended by ${by}: ${reason}`;
		const told = yield* endWrites(store, id, row.parent, {
			ended: "failed",
			error,
		});
		const withdrawn = yield* withdrawals(
			store,
			id,
			laid(yield* store.load(id)),
			by ?? flowParty(id),
			`ended: ${reason}`,
		);
		const next = openedByEnd(id);
		const delivers = next === undefined ? [] : yield* setAside(store, id, next);
		const [ended] = yield* store.append([
			{
				entityId: id,
				facts: [
					{
						type: "flow_failed",
						error,
						...(by === undefined ? {} : { by }),
						reason,
					},
				],
				after: row.head,
			},
			...told,
			...withdrawn,
			...delivers,
		]);
		return ended as Fact;
	}).pipe(Effect.retry({ times: HOLD_ACT_TRIES - 1, while: standingStale }));

const setAside = (
	store: Store,
	id: string,
	next: FlowId,
): Effect.Effect<ReadonlyArray<Write>, StoreError> =>
	Effect.gen(function* () {
		const journal = yield* store.load(id);
		const started = journal.find(
			(fact) => fact.kind === "flow_started",
		) as Fact;
		const bounds = [...takenBounds(journal)];
		const opened = yield* Effect.orDie(
			startOf(`the end of ${id}`, next, {
				flow: String(started.payload.flow),
				input: started.payload.input ?? null,
				takes: Schema.Unknown,
				version: startedVersion(id, started),
				bounds: bounds.length === 0 ? undefined : bounds,
			}),
		);
		return [{ entityId: next, facts: [opened], after: 0 }];
	});

interface Index {
	count: number;
	last: JournalFact | undefined;
	readonly positions: Map<JournalFact, number>;
	readonly firsts: Map<string, JournalFact>;
	readonly steps: Map<string, Map<string, Array<JournalFact>>>;
	readonly names: Map<string, Map<string, Array<JournalFact>>>;
	readonly bounds: Map<string, number>;
}

const indexes = new WeakMap<ReadonlyArray<JournalFact>, Index>();

const listUnder = (
	lists: Map<string, Map<string, Array<JournalFact>>>,
	fact: JournalFact,
	value: unknown,
): void => {
	if (typeof value !== "string") return;
	let byValue = lists.get(fact.kind);
	if (byValue === undefined) {
		byValue = new Map();
		lists.set(fact.kind, byValue);
	}
	const list = byValue.get(value);
	if (list === undefined) byValue.set(value, [fact]);
	else list.push(fact);
};

const indexed = (facts: ReadonlyArray<JournalFact>): Index => {
	let index = indexes.get(facts);
	if (
		index === undefined ||
		index.count > facts.length ||
		(index.count > 0 && facts[index.count - 1] !== index.last)
	) {
		index = {
			count: 0,
			last: undefined,
			positions: new Map(),
			firsts: new Map(),
			steps: new Map(),
			names: new Map(),
			bounds: new Map(),
		};
		indexes.set(facts, index);
	}
	for (; index.count < facts.length; index.count += 1) {
		const fact = facts[index.count] as JournalFact;
		if (!index.positions.has(fact)) index.positions.set(fact, index.count);
		if (!index.firsts.has(fact.kind)) index.firsts.set(fact.kind, fact);
		listUnder(index.steps, fact, fact.payload.step);
		listUnder(index.names, fact, fact.payload.name);
		raiseBounds(index.bounds, fact);
		index.last = fact;
	}
	return index;
};

const parentOf = (context: Context): unknown =>
	find(context.journal.facts, "flow_started")?.payload.parent;

const NONE: ReadonlyArray<JournalFact> = Object.freeze([]);

export const positionOf = (
	facts: ReadonlyArray<JournalFact>,
	fact: JournalFact,
): number => indexed(facts).positions.get(fact) ?? -1;

const failureOf = (
	context: Context,
	name: string,
	caught: boolean,
): JournalFact | undefined => {
	const { facts } = context.journal;
	const failures = indexed(facts).steps.get("step_failed")?.get(name);
	if (failures === undefined) return undefined;
	const handed = caught
		? handedOf(context).findLast(({ step, fact }) => step === name && fact)
		: undefined;
	const last = handed?.fact ? positionOf(facts, handed.fact) : -1;
	return failures.find(
		(fact) =>
			!isPast(facts, fact) &&
			isCaught(fact) === caught &&
			positionOf(facts, fact) > last,
	);
};

interface Handed {
	readonly step: string;
	readonly value: unknown;
	readonly error?: unknown;
	fact?: JournalFact | undefined;
	write?: NewFact | undefined;
}

const handed = new WeakMap<Context, Array<Handed>>();

const handedOf = (context: Context): Array<Handed> => {
	let list = handed.get(context);
	if (list === undefined) {
		list = [];
		handed.set(context, list);
	}
	return list;
};

/**
 * The `step_failed` lands with the next fact the pass writes, which says that the body went on. A run
 * that ends of the failure writes none, and the step runs again.
 */
const failLive = <E>(
	context: Context,
	step: string,
	error: E,
): Effect.Effect<never, E> =>
	Effect.suspend(() => {
		if (
			error instanceof Waiting ||
			error instanceof StepRefused ||
			(error instanceof StaleWrite && error.entityId === context.id)
		) {
			return Effect.fail(error);
		}
		const failure = failureKept(error);
		const value = failureHanded(failure);
		handedOf(context).push({
			step,
			value,
			error,
			write: {
				type: "step_failed",
				step,
				error: describeError(error),
				...(failure === undefined ? {} : { failure }),
			},
		});
		return Effect.fail(value as E);
	});

const failRecorded = (
	context: Context,
	step: string,
	fact: JournalFact,
): Effect.Effect<never, never> =>
	Effect.suspend(() => {
		reach(context, fact);
		const { failure } = fact.payload;
		const value = emptied.has(failure as object)
			? failure
			: failureHanded(failure);
		handedOf(context).push({ step, value, fact });
		return Effect.fail(value as never);
	});

const comesOf = (error: unknown, value: unknown, depth = 0): boolean => {
	if (Object.is(error, value)) {
		return depth === 0 || (typeof value === "object" && value !== null);
	}
	if (
		depth === 8 ||
		typeof error !== "object" ||
		error === null ||
		emptied.has(error)
	) {
		return false;
	}
	return Array.isArray(error)
		? error.some((each) => comesOf(each, value, depth + 1))
		: "cause" in error && comesOf(error.cause, value, depth + 1);
};

const endedOf = (context: Context, error: unknown): Handed | undefined =>
	handedOf(context).findLast(({ value }) => comesOf(error, value));

type EndedOf = (step: string, head: number) => void;

const uncaught =
	(context: Context, tell: EndedOf) =>
	<A, E, R>(body: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.catchCause(body, (cause) => {
			const own = (failed: unknown): unknown => {
				const each = endedOf(context, failed);
				if (each === undefined) return failed;
				each.write = undefined;
				if (each.fact !== undefined) tell(each.step, context.journal.seq);
				return Object.is(each.value, failed) && Object.hasOwn(each, "error")
					? each.error
					: failed;
			};
			const reasons = cause.reasons.map((reason) => {
				if (Cause.isInterruptReason(reason)) return reason;
				const failed = Cause.isFailReason(reason)
					? reason.error
					: reason.defect;
				const was = own(failed);
				if (Object.is(was, failed)) return reason;
				return Cause.isFailReason(reason)
					? Cause.makeFailReason(was as E)
					: Cause.makeDieReason(was);
			});
			return Effect.failCause(Cause.fromReasons(reasons));
		});

const refusalAfter = (
	facts: ReadonlyArray<JournalFact>,
	name: string,
	ended: JournalFact,
): JournalFact | undefined =>
	facts.find(
		(fact) =>
			fact.kind === "guard_refused" &&
			fact.payload.name === name &&
			fact.seq > ended.seq,
	);

const leftOpen = (
	facts: ReadonlyArray<JournalFact>,
	name: string,
	kind: string,
): JournalFact["payload"] | undefined =>
	named(facts, "wait_started", name).length > 0
		? undefined
		: snapshotIn(facts)?.open.find(
				({ payload }) =>
					payload.name === name && waitKind({ payload }) === kind,
			)?.payload;

const openedAt = (
	facts: ReadonlyArray<JournalFact>,
	name: string,
	k: number,
): JournalFact | undefined =>
	named(facts, "wait_started", name)[
		k - 1 - named(facts, "wait_ended", name).filter(isCarried).length
	];

export const startedAt = (started: JournalFact): number =>
	snapshotIn([started])?.at ?? started.at;

const reached = new WeakMap<Context, Set<JournalFact>>();

interface Line {
	run: number;
	atOnce: number | undefined;
	readonly waiting: Map<
		string,
		{
			readonly run: number;
			readonly from: number;
			readonly hand: (held: JournalFact | undefined) => void;
		}
	>;
	readonly interrupted: Map<string, number>;
	readonly look: () => void;
}

const lines = new WeakMap<Context, Line>();

const reach = (context: Context, fact: JournalFact): void => {
	if (isCarried(fact)) {
		reached.get(context)?.add(fact);
	} else {
		context.cursor.index = positionOf(context.journal.facts, fact);
	}
	context.cursor.at = fact.at;
	lines.get(context)?.look();
};

const record = (
	facts: ReadonlyArray<NewFact>,
	domain: ReadonlyArray<Recorded> = [],
	derive?: Write["derive"],
	statements: ReadonlyArray<Staged> = [],
	end?: NewFact,
): Effect.Effect<ReadonlyArray<JournalFact>, StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		// Asked at every write, since a step or a wait already running is not told that its pass was refused; a
		// defect, since no `catch` in the body may recover it.
		const pass = openWaits.get(context);
		if (pass?.refused !== undefined) return yield* Effect.die(pass.refused);
		if (pass?.closed !== undefined) {
			return yield* Effect.die(
				new Error(
					`${context.id} closed into ${pass.closed}, so nothing more is written; next: close in the body's last step, yield* step("close", continueAs(input))`,
				),
			);
		}
		let beside = domain;
		const appended: Effect.Effect<
			ReadonlyArray<JournalFact>,
			StaleWrite | StoreError
		> = Effect.suspend(() =>
			Effect.gen(function* () {
				const caught = handedOf(context).filter(({ write }) => write);
				const after = context.journal.seq + caught.length;
				const journal: ReadonlyArray<Write> = [
					...(caught.length === 0
						? []
						: [
								{
									entityId: context.id,
									facts: caught.map(({ write }) => write as NewFact),
									after: context.journal.seq,
								},
							]),
					{ entityId: context.id, facts, after, derive },
					...(end === undefined
						? []
						: [
								{
									entityId: context.id,
									facts: [end],
									after: after + facts.length,
								},
							]),
				];
				const written = yield* statements.length === 0
					? context.store.append([...beside, ...journal])
					: context.store.append([...beside, ...journal], { statements });
				const count = facts.length + (end === undefined ? 0 : 1);
				const mine = written.slice(written.length - count).map(journalFact);
				const before = written
					.slice(written.length - count - caught.length, written.length - count)
					.map(journalFact);
				caught.forEach((each, at) => {
					each.fact = before[at];
					each.write = undefined;
				});
				context.journal.facts.push(...before, ...mine);
				context.journal.seq = after + count;
				return mine;
			}),
		).pipe(
			Effect.catchIf(
				(error): error is StaleWrite =>
					error instanceof StaleWrite && error.entityId === context.id,
				(stale) => {
					const was = [...context.journal.facts];
					return Effect.flatMap(caughtUp(context), (caught) => {
						if (!caught) return Effect.fail(stale);
						const { facts: now } = context.journal;
						const next = nextSegment(context.id);
						beside = beside.map((write) =>
							write.entityId === next
								? {
										...write,
										facts: write.facts.map((fact) =>
											openedAgain(fact, was, now),
										),
									}
								: write,
						);
						return appended;
					});
				},
			),
		);
		return yield* context.writes.withPermits(1)(appended);
	});

const caughtUp = (context: Context): Effect.Effect<boolean, StoreError> =>
	Effect.map(
		lostAbove(context.store, context.id, context.journal.seq),
		(lost) => {
			context.journal.facts.push(...lost.map(journalFact));
			context.journal.seq += lost.length;
			return lost.length > 0;
		},
	);

export const lostAbove = (
	store: Pick<Store, "load">,
	id: string,
	after: number,
): Effect.Effect<ReadonlyArray<Fact>, StoreError> =>
	Effect.map(store.load(id, { after }), (landed) =>
		landed.every(({ kind }) => MONEY.has(kind)) ? landed : [],
	);

const keepBilled = (
	context: Context,
	name: string,
	calls: ReadonlyArray<Billed>,
	unsure = false,
): Effect.Effect<boolean> =>
	calls.length === 0
		? Effect.succeed(true)
		: context.writes
				.withPermits(1)(
					Effect.gen(function* () {
						const facts = calls.map(({ type, cost }) => ({
							type,
							step: name,
							cost,
						}));
						const after = context.journal.seq;
						const fenced = yield* Effect.result(
							context.store.append([{ entityId: context.id, facts, after }]),
						);
						if (fenced._tag === "Success") {
							context.journal.facts.push(...fenced.success.map(journalFact));
							context.journal.seq = after + facts.length;
							return true;
						}
						if (!(fenced.failure instanceof StaleWrite)) return false;
						const landed = unsure
							? yield* context.store.load(context.id, { after })
							: [];
						const committed = landed.some(
							({ kind, payload }) =>
								kind === "step_completed" &&
								payload.step === name &&
								payload.worker === context.worker,
						);
						if (!committed) {
							// With no fence, after another holder's facts: the money is spent whoever holds the flow, and `lostAbove`
							// lets that holder's next append pass over this one kind.
							yield* context.store.append([
								{
									entityId: context.id,
									facts: facts.map((fact) => ({ ...fact, type: LOST })),
								},
							]);
						}
						return true;
					}),
				)
				.pipe(
					Effect.catch(() => Effect.succeed(false)),
					Effect.uninterruptible,
				);

export const find = (
	facts: ReadonlyArray<JournalFact>,
	kind: string,
	key?: string,
	value?: unknown,
): JournalFact | undefined => {
	if (key === undefined) return indexed(facts).firsts.get(kind);
	if ((key === "step" || key === "name") && typeof value === "string") {
		const index = indexed(facts);
		return (key === "step" ? index.steps : index.names)
			.get(kind)
			?.get(value)?.[0];
	}
	return facts.find(
		(fact) => fact.kind === kind && fact.payload[key] === value,
	);
};

const counted = new WeakMap<
	Context,
	{ readonly waits: Map<string, number>; readonly guards: Map<string, number> }
>();

const occurrence = (
	context: Context,
	of: "waits" | "guards",
	name: string,
): number => {
	let calls = counted.get(context);
	if (calls === undefined) {
		calls = { waits: new Map(), guards: new Map() };
		counted.set(context, calls);
	}
	const k = (calls[of].get(name) ?? 0) + 1;
	calls[of].set(name, k);
	return k;
};

/** The index's own list, no copy: read it before the next `record`. */
export const named = (
	facts: ReadonlyArray<JournalFact>,
	kind: "wait_started" | "wait_ended",
	name: string,
): ReadonlyArray<JournalFact> =>
	indexed(facts).names.get(kind)?.get(name) ?? NONE;

export const boundOf = (
	facts: ReadonlyArray<JournalFact>,
	name: string,
): number => indexed(facts).bounds.get(name) ?? 0;

export const takenBounds = (
	facts: ReadonlyArray<{
		readonly kind: string;
		readonly payload: { readonly [key: string]: unknown };
	}>,
): ReadonlyMap<string, number> => {
	const bounds = new Map<string, number>();
	for (const fact of facts) raiseBounds(bounds, fact);
	return bounds;
};

export interface RunStop {
	readonly told: Deferred.Deferred<Duration.Input>;
	readonly left: Latch.Latch;
	keep: Effect.Effect<void>;
	trying: number;
	asked: boolean;
}

const stops = new WeakMap<Context, RunStop>();

const isTold = ({ told }: RunStop): boolean => Deferred.isDoneUnsafe(told);

/** How long a failed try counts as running: a body it ends is over by then, and one still there caught it. */
const FAILING = Duration.millis(100);

const leftOnce = (stop: RunStop): void => {
	if (stop.asked && stop.trying === 0) stop.left.openUnsafe();
};

/** Never ends by itself, so that a step beside it is not cut. */
const leave = (stop: RunStop): Effect.Effect<never> =>
	Effect.suspend(() => {
		stop.asked = true;
		leftOnce(stop);
		return Effect.never;
	});

const tryOf = <A, E, R>(
	context: Context,
	run: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
	Effect.gen(function* () {
		const stop = stops.get(context);
		if (stop === undefined || (yield* Stepping) !== undefined) {
			return yield* run;
		}
		if (isTold(stop)) return yield* leave(stop);
		return yield* Effect.acquireUseRelease(
			Effect.sync(() => {
				stop.trying += 1;
			}),
			() => run,
			(_, exit) =>
				Effect.suspend(() => {
					const ended = Effect.sync(() => {
						stop.trying -= 1;
						leftOnce(stop);
					});
					return Exit.isSuccess(exit)
						? ended
						: Effect.forkDetach(Effect.delay(ended, FAILING));
				}),
		);
	});

const stepped = new WeakMap<Context, Set<string>>();

export const Stepping = EffectContext.Reference<string | undefined>(
	"@psytogen/flow/Stepping",
	{ defaultValue: () => undefined },
);

const stepsOf = (context: Context): Set<string> => {
	let names = stepped.get(context);
	if (names === undefined) {
		names = new Set();
		stepped.set(context, names);
	}
	return names;
};

const finals = new WeakMap<Context, Set<string>>();

const openWaits = new WeakMap<
	Context,
	{
		kept: { readonly name: string } | undefined;
		refused: WaitsOverlap | WaitForked | LeftBehind | UnfixedName | undefined;
		closed: string | undefined;
		readonly left: Array<string>;
	}
>();

const passOf = (context: Context) => {
	let pass = openWaits.get(context);
	if (pass === undefined) {
		pass = { kept: undefined, refused: undefined, closed: undefined, left: [] };
		openWaits.set(context, pass);
	}
	return pass;
};

const bodies = new WeakMap<Context, unknown>();

const bodyOf = (context: Context): Effect.Effect<void> =>
	Effect.map(Effect.fiber, (fiber) => {
		bodies.set(context, fiber);
	});

/** Not asked inside a step, whose effect has a fiber of its own. */
const own = (
	context: Context,
	what: "wait" | "guard",
	name: string,
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const body = bodies.get(context);
		if (body === undefined || body === (yield* Effect.fiber)) return;
		if ((yield* Stepping) !== undefined) return;
		const pass = passOf(context);
		pass.refused ??= new WaitForked({ flow: context.flow, what, name });
		return yield* Effect.die(pass.refused);
	});

export const nameFor = (
	what: string,
	name: unknown,
	options?: Keyed,
): Effect.Effect<string, never, FlowContext> =>
	Effect.flatMap(FlowContext, (context) => {
		if (isName(name)) return Effect.succeed(keyed(name, options?.key));
		const pass = passOf(context);
		pass.refused ??= new UnfixedName({ flow: context.flow, what });
		return Effect.die(pass.refused);
	});

const settled = (
	context: Context,
	at: string,
	wait = false,
): Effect.Effect<void> =>
	Effect.suspend(() => {
		const pass = passOf(context);
		if (pass.refused === undefined) {
			const [step] = pass.left;
			if (step !== undefined) {
				pass.refused = new LeftBehind({
					flow: context.flow,
					what: "step",
					name: step,
					at,
				});
			} else if (!wait && pass.kept !== undefined) {
				pass.refused = new LeftBehind({
					flow: context.flow,
					what: "wait",
					name: pass.kept.name,
					at,
				});
			}
		}
		return pass.refused === undefined ? Effect.void : Effect.die(pass.refused);
	});

/** Yields once, so that a wait begun beside it is refused before this one reads or writes. */
const begin = (
	context: Context,
	name: string,
): Effect.Effect<{ readonly name: string }, WaitsOverlap> =>
	Effect.gen(function* () {
		const pass = passOf(context);
		yield* own(context, "wait", name);
		yield* settled(context, `wait "${name}"`, true);
		if (pass.kept !== undefined) {
			const overlap = new WaitsOverlap({
				flow: context.flow,
				first: pass.kept.name,
				second: name,
			});
			pass.refused = overlap;
			return yield* Effect.fail(overlap);
		}
		const keep = { name };
		pass.kept = keep;
		yield* Effect.yieldNow;
		const { refused } = pass;
		if (refused instanceof WaitsOverlap) return yield* Effect.fail(refused);
		if (refused !== undefined) return yield* Effect.die(refused);
		return keep;
	});

const release = (context: Context, keep: { readonly name: string }): void => {
	const pass = openWaits.get(context);
	if (pass?.kept === keep) pass.kept = undefined;
};

const entitiesOf = (record: ReadonlyArray<Recorded>): Array<string> => [
	...new Set(record.map((recorded) => recorded.entityId)),
];

const readsOf = (
	reads: ReadonlyArray<string> | undefined,
): { readonly reads?: ReadonlyArray<string> } =>
	reads === undefined || reads.length === 0
		? {}
		: { reads: [...new Set(reads)] };

const fromOf = (
	earlier: ReadonlyArray<Fact>,
): { readonly [key: string]: unknown } => {
	const from: Record<string, number> = {};
	for (const fact of earlier) {
		if (!Object.hasOwn(from, fact.entityId)) from[fact.entityId] = fact.seq;
	}
	return Object.keys(from).length === 0 ? {} : { from };
};

export const now = (): Effect.Effect<number, never, Engine> =>
	Effect.gen(function* () {
		return (yield* FlowContext).cursor.at;
	});

const PASSED = new Set([
	"step_completed",
	"wait_started",
	"wait_ended",
	"step_failed",
	"guard_refused",
]);

class ReplayEnd {
	readonly _tag = "ReplayEnd";
	constructor(
		readonly asked: string,
		readonly exhausted?: Exhausted,
	) {}
}

export interface Exhausted {
	readonly spent: number;
	readonly budget: number;
}

export const askedOver =
	(exhausted: Effect.Effect<Exhausted | undefined, never, FlowContext>) =>
	<A, E, R>(
		asking: Effect.Effect<A, E, R>,
	): Effect.Effect<A, E, R | FlowContext> =>
		Effect.flatMap(FlowContext, ({ replay }) =>
			replay
				? Effect.catchDefect(asking, (defect) =>
						defect instanceof ReplayEnd
							? Effect.flatMap(exhausted, (each) =>
									Effect.die(new ReplayEnd(defect.asked, each)),
								)
							: Effect.die(defect),
					)
				: asking,
		);

class Divergence {
	readonly _tag = "Divergence";
	constructor(readonly message: string) {}
}

class ReplayWrite extends Error {
	readonly _tag = "ReplayWrite";
}

const startsOf = (context: Context, step: string): ReadonlyArray<number> => {
	const { facts } = context.journal;
	const starts = indexed(facts).steps.get("step_started")?.get(step) ?? NONE;
	return starts.map((fact) => positionOf(facts, fact));
};

const endedLater = (context: Context, end: JournalFact): boolean => {
	const step = String(end.payload.step);
	const at = lines.get(context)?.interrupted.get(step);
	if (at === undefined) return false;
	const place = positionOf(context.journal.facts, end);
	const starts = startsOf(context, step).filter((start) => start < place);
	return starts.length > 1 || starts.some((start) => start > at);
};

const nextPassed = (context: Context): JournalFact | undefined => {
	const { facts } = context.journal;
	return facts
		.slice(context.cursor.index + 1)
		.find(
			(fact) =>
				PASSED.has(fact.kind) &&
				!isPast(facts, fact) &&
				!endedLater(context, fact),
		);
};

/**
 * What ends a step's wait is what the body does, never time: a turn is a microtask, and `nextTick` comes
 * once all have run and before anything from outside the process.
 */
const lineFor = (context: Context, inner: Clock.Clock) => {
	const turns = new Scheduler.MixedScheduler("sync").makeDispatcher();
	const waiting: Line["waiting"] = new Map();
	let ready = 0;
	let asleep = 0;
	let looking = false;
	let settling = false;
	const run = (task: () => void) => () => {
		line.run += 1;
		task();
	};
	const handNext = (): boolean => {
		const held = nextPassed(context);
		const next = waiting.get(held?.payload.step as string);
		next?.hand(held);
		return next !== undefined;
	};
	const stuck = (): boolean =>
		waiting.size > 0 &&
		ready === 0 &&
		(asleep === 0 || (nextPassed(context) === undefined && !isOver(context)));
	const settle = () => {
		if (settling || !stuck()) return;
		settling = true;
		process.nextTick(
			run(() => {
				settling = false;
				if (!stuck() || handNext()) return;
				const [first] = waiting.values();
				first?.hand(nextPassed(context));
			}),
		);
	};
	const look = () => {
		if (looking || waiting.size === 0) return;
		looking = true;
		turns.scheduleTask(
			run(() => {
				looking = false;
				if (!handNext()) settle();
			}),
			0,
		);
	};
	const line: Line = {
		run: 0,
		atOnce: undefined,
		waiting,
		interrupted: new Map(),
		look,
	};
	const scheduler: Scheduler.Scheduler = {
		executionMode: "async",
		shouldYield: (fiber) =>
			fiber.currentOpCount >= fiber.cache.maxOpsBeforeYield,
		makeDispatcher: () => ({
			scheduleTask: (task, priority) => {
				ready += 1;
				turns.scheduleTask(
					run(() => {
						task();
						ready -= 1;
						if (ready === 0) look();
					}),
					priority,
				);
			},
			flush: () => turns.flush(),
		}),
	};
	const woken = Effect.sync(
		run(() => {
			asleep -= 1;
			look();
		}),
	);
	const clock: Clock.Clock = Object.assign(Object.create(inner), {
		sleep: (duration: Duration.Duration) =>
			Duration.isFinite(duration)
				? Effect.suspend(() => {
						asleep += 1;
						return Effect.ensuring(inner.sleep(duration), woken);
					})
				: inner.sleep(duration),
	});
	return { line, scheduler, clock };
};

const isOver = (context: Context): boolean =>
	lifecycleOf(context.journal.facts).state === "ended";

/**
 * Not asked of a run that handed a step its end at once: live, that end may have come later, and what
 * the body asked for on it is written before a start already waiting.
 */
const outOfTurn = (
	context: Context,
	line: Line,
	step: string,
): string | undefined => {
	const [begun] = startsOf(context, step);
	if (begun === undefined || line.atOnce === line.run) return undefined;
	for (const [name, { run, from }] of line.waiting) {
		if (run !== line.run || begun < from) continue;
		const [start] = startsOf(context, name);
		if (start === undefined || start > begun) return name;
	}
	return undefined;
};

const atOnce = (context: Context, end: JournalFact): boolean => {
	const { facts } = context.journal;
	const place = positionOf(facts, end);
	const begun = startsOf(context, String(end.payload.step))
		.filter((start) => start < place)
		.at(-1);
	return !facts
		.slice((begun ?? place) + 1, place)
		.some((fact) => fact.kind === "step_started");
};

const placeOf = (
	context: Context,
	step: string,
): Effect.Effect<JournalFact | undefined, StaleWrite | StoreError, Engine> =>
	Effect.suspend(() => {
		const line = lines.get(context);
		const held = nextPassed(context);
		if (line === undefined) return Effect.succeed(held);
		const before = outOfTurn(context, line, step);
		if (before !== undefined) return missStep(context, before, held);
		if (held?.payload.step === step && atOnce(context, held)) {
			line.atOnce = line.run;
			return Effect.succeed(held);
		}
		return Effect.callback<JournalFact | undefined>((resume) => {
			line.waiting.set(step, {
				run: line.run,
				from: context.cursor.index,
				hand: (found) => {
					line.waiting.delete(step);
					resume(Effect.succeed(found));
					line.look();
				},
			});
			line.look();
			return Effect.sync(() => {
				line.waiting.delete(step);
				line.interrupted.set(step, context.cursor.index);
				line.look();
			});
		});
	});

const waitKind = (fact: Pick<JournalFact, "payload">): string =>
	typeof fact.payload.kind === "string" ? fact.payload.kind : "timer";

const endCause = (fact: JournalFact): string =>
	typeof fact.payload.took === "string"
		? ` by ${fact.payload.took}`
		: fact.payload.timedOut === true
			? " at its deadline"
			: "";

const describeFact = (fact: JournalFact | undefined): string =>
	fact === undefined
		? "no further step"
		: fact.kind === "step_completed"
			? `step ${String(fact.payload.step)}`
			: fact.kind === "step_failed"
				? `the failure of step ${String(fact.payload.step)}`
				: fact.kind === "guard_refused"
					? `the refusal of guard ${String(fact.payload.name)}`
					: fact.kind === "wait_started"
						? waitKind(fact) === "timer"
							? `wait ${String(fact.payload.name)}`
							: `${waitKind(fact)} wait ${String(fact.payload.name)}`
						: `the end of wait ${String(fact.payload.name)}${endCause(fact)}`;

const miss = (
	context: Context,
	asked: string,
	held: JournalFact | undefined,
	write: NewFact,
): Effect.Effect<never, StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		if (held === undefined && !isOver(context)) {
			return yield* Effect.die(new ReplayEnd(asked));
		}
		yield* record([write]).pipe(
			Effect.catchDefect((defect) =>
				defect instanceof ReplayWrite ? Effect.void : Effect.die(defect),
			),
		);
		return yield* Effect.die(
			new Divergence(`${asked}: the journal holds ${describeFact(held)} here`),
		);
	});

const missStep = (
	context: Context,
	step: string,
	held: JournalFact | undefined,
): Effect.Effect<never, StaleWrite | StoreError, Engine> =>
	miss(context, `step ${step}`, held, {
		type: "step_completed",
		step,
		result: null,
		worker: context.worker,
		entities: [],
	});

const readOnly = (store: Store): Store => ({
	...store,
	append: () => Effect.die(new ReplayWrite("a replay writes nothing: append")),
	fork: () => Effect.die(new ReplayWrite("a replay writes nothing: fork")),
});

export interface StepOptions extends Keyed {
	readonly attempts: number;
	readonly timeout?: Duration.Input | undefined;
	readonly final?: true | undefined;
}

interface PlainOptions extends Keyed {
	readonly timeout?: Duration.Input | undefined;
}

export interface AbandonOptions extends Keyed {
	readonly onConflict: "abandon";
	readonly attempts?: number | undefined;
	readonly timeout?: Duration.Input | undefined;
	readonly final?: true | undefined;
}

export function step<A, E, R, const N>(
	name: Fixed<N>,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options?: PlainOptions,
): Effect.Effect<
	A,
	E | Refused<R> | StepRefused | RepeatedStep | StaleWrite | StoreError,
	Exclude<R, Writes> | Engine
>;
export function step<A, E, R, const N>(
	name: Fixed<N>,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options: AbandonOptions & { readonly attempts: number },
): Effect.Effect<
	A | Conflicted,
	StepFailed | StepRefused | Waiting | RepeatedStep | StaleWrite | StoreError,
	Exclude<R, Writes> | Engine
>;
export function step<A, E, R, const N>(
	name: Fixed<N>,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options: AbandonOptions,
): Effect.Effect<
	A | Conflicted,
	E | Refused<R> | StepRefused | RepeatedStep | StaleWrite | StoreError,
	Exclude<R, Writes> | Engine
>;
export function step<A, E, R, const N>(
	name: Fixed<N>,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options: StepOptions,
): Effect.Effect<
	A,
	StepFailed | StepRefused | Waiting | RepeatedStep | StaleWrite | StoreError,
	Exclude<R, Writes> | Engine
>;
export function step<A, E, R, const N>(
	name: Fixed<N>,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options?: AnyStepOptions,
): Effect.Effect<
	A | Conflicted,
	| E
	| Refused<R>
	| StepFailed
	| StepRefused
	| Waiting
	| RepeatedStep
	| StaleWrite
	| StoreError,
	Exclude<R, Writes> | Engine
> {
	return Effect.flatMap(FlowContext, (context) =>
		Effect.flatMap(nameFor("step", name, options), (step) =>
			stepIn(context, step, effect, options),
		),
	);
}

export const stepAs = <A, E, R>(
	name: string,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options?: PlainOptions,
) =>
	Effect.flatMap(FlowContext, (context) =>
		stepIn(context, name, effect, options),
	) as Effect.Effect<
		A,
		E | Refused<R> | StepRefused | RepeatedStep | StaleWrite | StoreError,
		Exclude<R, Writes> | Engine
	>;

export const answeringStep = <A, E, R>(
	name: string,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	onRefused: (refusal: Refusal) => A,
): Effect.Effect<
	A,
	E | StepRefused | RepeatedStep | StaleWrite | StoreError,
	Exclude<R, Writes> | Engine
> =>
	Effect.flatMap(FlowContext, (context) =>
		stepIn(context, name, effect, undefined, onRefused),
	) as Effect.Effect<
		A,
		E | StepRefused | RepeatedStep | StaleWrite | StoreError,
		Exclude<R, Writes> | Engine
	>;

const stepIn = <A, E, R>(
	context: Context,
	name: string,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options: AnyStepOptions | undefined,
	onRefused?: (refusal: Refusal) => A,
): Effect.Effect<
	A | Conflicted,
	| E
	| Refused<R>
	| StepFailed
	| StepRefused
	| Waiting
	| RepeatedStep
	| StaleWrite
	| StoreError,
	Exclude<R, Writes> | Engine
> =>
	Effect.gen(function* () {
		yield* settled(context, `step "${name}"`);
		const names = stepsOf(context);
		if (names.has(name)) {
			return yield* Effect.fail(
				new RepeatedStep({ flow: context.flow, step: name }),
			);
		}
		names.add(name);
		return yield* answerOf(
			context,
			name,
			effect.pipe(Effect.provideService(Stepping, name)),
			options,
			onRefused,
		).pipe(
			// Kept and not refused: when the whole run is being stopped, nothing of the pass comes after.
			Effect.onInterrupt(() =>
				Effect.sync(() => {
					if (!context.replay) passOf(context).left.push(name);
				}),
			),
			Effect.tapCause(() => Effect.sync(() => names.delete(name))),
		);
	});

const unreadIn = (
	entityId: string,
	facts: ReadonlyArray<NewFact>,
	schema: ModuleFacts<unknown>,
	versions: { readonly [kind: string]: number } | undefined,
): { readonly kind: string; readonly issues: string } | undefined => {
	for (const fact of facts) {
		try {
			readFact(
				{
					entityId,
					seq: 0,
					kind: fact.type,
					payload: storable(fact),
					version: versions?.[fact.type] ?? 1,
				},
				schema,
				{ versions: versions ?? {}, upcast: {} },
			);
		} catch (error) {
			if (!(error instanceof FactUnreadable)) throw error;
			return { kind: fact.type, issues: error.issues };
		}
	}
	return undefined;
};

const strategyOf = (write: Recorded): string =>
	write.fence ?? (write.after === undefined ? "any" : "fresh");

export const writesFor = (
	of: string,
	recorded: ReadonlyArray<Recorded>,
	own: FlowId | undefined,
	store: Pick<Store, "load">,
): Effect.Effect<ReadonlyArray<Write>, StoreError> =>
	Effect.suspend(() => {
		const die = (problem: string) => Effect.die(new Error(`${of} ${problem}`));
		const strategies = new Map<string, Array<string>>();
		const writes: Array<Write> = [];
		const written = new Set<NewFact>();
		for (const write of recorded) {
			const { entityId, facts, after, versions } = write;
			const fence = strategyOf(write);
			if (own !== undefined && entityId === own) {
				return die(
					`records on ${entityId}, the flow's own journal, which only the step's step_completed writes; next: record its facts on an entity of their own`,
				);
			}
			if (fence === "fresh" && after === undefined) {
				return die(
					`writes ${entityId} fresh with no after; next: give after, the highest seq the step read of it`,
				);
			}
			if (fence === "new" && after !== undefined) {
				return die(
					`writes ${entityId} new and gives after ${after}; next: drop after, a new write lands at seq 1`,
				);
			}
			if (fence === "any" && after !== undefined) {
				return die(
					`writes ${entityId} any and gives after ${after}; next: drop after, or write it fresh`,
				);
			}
			if (fence !== "fresh" && fence !== "new" && fence !== "any") {
				return die(
					`writes ${entityId} with the strategy ${JSON.stringify(fence)}; next: fresh, new or any`,
				);
			}
			const bytes =
				recipientIn(entityId) !== undefined ||
				facts.some((fact) => !made.has(fact))
					? entityIdBytesOver(entityId)
					: undefined;
			if (bytes !== undefined) {
				return die(
					`writes ${JSON.stringify(shown(entityId))}, an id of ${bytes} bytes, and a module's entity or a party's takes one of at most ${MOST_ENTITY_BYTES}; next: give a shorter id`,
				);
			}
			const byHand = facts.find(
				(fact) =>
					(fact.type === "flow_started" || fact.type === "message_received") &&
					!made.has(fact),
			);
			if (byHand?.type === "flow_started") {
				return die(
					`records a flow_started on ${entityId} built by hand; next: start it with started(definition, id, input)`,
				);
			}
			if (byHand !== undefined) {
				return die(
					`records a message_received on ${entityId} built by hand; next: send it with stageSignal, sent by the run's caller, or report to a parent with reportTo`,
				);
			}
			const loose =
				recipientIn(entityId) === undefined
					? undefined
					: facts.find((fact) => !made.has(fact));
			if (loose !== undefined) {
				return die(
					`records a ${loose.type} on ${entityId}, a party's inbox or reading, built by hand; next: send a message with stageMessage and mark a reading with stageRead`,
				);
			}
			const forged = !isRequestId(entityId)
				? undefined
				: facts.find((fact) => !made.has(fact));
			if (forged !== undefined) {
				return die(
					`records a ${forged.type} on ${entityId}, a request, built by hand; next: open a request with openRequest and answer it with answerRequest`,
				);
			}
			for (const fact of facts) {
				const at = made.get(fact);
				if (at === undefined) continue;
				const wrong =
					at !== entityId
						? `a ${fact.type} made for ${at}`
						: written.has(fact)
							? `one ${fact.type} twice`
							: fact.type === "flow_started" &&
									(fence !== "new" || facts[0] !== fact)
								? "a flow_started that does not open its journal"
								: undefined;
				if (wrong !== undefined) {
					return die(
						`records on ${entityId} ${wrong}; next: write each start and signal once, at the id it was made for, as started(definition, id, input) and stageSignal make them`,
					);
				}
				written.add(fact);
			}
			const unread =
				write.schema === undefined
					? undefined
					: unreadIn(entityId, facts, write.schema, versions);
			if (unread !== undefined) {
				return die(
					`records a ${unread.kind} on ${entityId} that its module's facts do not read: ${unread.issues}; next: record what the module's facts.ts reads, a value from outside checked where it comes in`,
				);
			}
			strategies.set(entityId, [...(strategies.get(entityId) ?? []), fence]);
			const parent =
				own === undefined || entityId === nextSegment(own) ? undefined : own;
			const family =
				parent === undefined ||
				!facts.some((fact) => fact.type === "flow_started")
					? undefined
					: familyBytesOver(parent, entityId);
			if (family !== undefined) {
				return die(
					`starts a child at ${JSON.stringify(shown(entityId))}, whose id and its parent's take ${family} bytes, and a step's child takes at most ${MOST_FAMILY_BYTES} with its parent's; next: start the child at a shorter id`,
				);
			}
			writes.push({
				entityId,
				facts:
					parent === undefined
						? facts
						: facts.map((fact) =>
								fact.type === "flow_started" ? { ...fact, parent } : fact,
							),
				...(versions === undefined ? {} : { versions }),
				...(fence === "new"
					? { after: 0 }
					: fence === "fresh"
						? { after }
						: {}),
			});
		}
		for (const [entityId, each] of strategies) {
			if (each.length > 1 && each.some((fence) => fence !== "any")) {
				return die(
					`writes ${entityId} in ${each.length} writes, not all any, so they would conflict with each other at every run; next: give the entity one write, or write each any`,
				);
			}
		}
		return Effect.flatMap(handoffProblem(store, recorded, own), (problem) =>
			problem === undefined ? Effect.succeed(writes) : die(problem),
		);
	});

const writesOf = (
	context: Context,
	name: string,
	recorded: ReadonlyArray<Recorded>,
): Effect.Effect<ReadonlyArray<Write>, StoreError> =>
	writesFor(
		`step "${name}" of ${context.flow}`,
		recorded,
		context.id,
		context.store,
	);

const handoffProblem = (
	store: Pick<Store, "load">,
	recorded: ReadonlyArray<Recorded>,
	own: FlowId | undefined,
): Effect.Effect<string | undefined, StoreError> =>
	Effect.gen(function* () {
		const starts = new Set(
			recorded
				.filter((write) => write.facts[0]?.type === "flow_started")
				.map((write) => write.entityId),
		);
		for (const { entityId, facts } of recorded) {
			const thread = threaded(entityId);
			if (thread === undefined) continue;
			for (const fact of facts) {
				const to = fact.type === "thread_held" ? fact.flow : undefined;
				if (typeof to !== "string") continue;
				if (own === undefined) {
					return `hands the thread of ${thread} on outside a flow; next: hand a thread on only from a step of the flow holding it`;
				}
				if (to !== thread && !starts.has(to)) {
					return `hands the thread of ${thread} to ${to}, a flow it does not start; next: hand a thread to a flow the same step starts with started(definition, id, input), or back to ${thread}`;
				}
				const running = segmentOf(own).first;
				const holder = segmentOf(yield* handedTo(store, thread)).first;
				if (holder !== running) {
					return `hands the thread of ${thread}, which ${holder} holds, not ${running}; next: hand a thread on only from a step of the flow holding it`;
				}
			}
		}
		return undefined;
	});

const answered = <A>(fact: JournalFact): A | Conflicted => {
	const abandoned = fact.payload.abandoned;
	if (typeof abandoned === "object" && abandoned !== null) {
		const { entityId, seq } = abandoned as {
			readonly entityId?: unknown;
			readonly seq?: unknown;
		};
		return new Conflicted({ entityId: String(entityId), seq: Number(seq) });
	}
	return fact.payload.result as A;
};

const refusedIn = (
	fact: JournalFact,
	flow: string,
): StepRefused | undefined => {
	const refused = refusalIn(fact.payload);
	return refused === undefined
		? undefined
		: new StepRefused({ flow, step: String(fact.payload.step), ...refused });
};

const answerFrom = <A>(
	context: Context,
	fact: JournalFact,
): Effect.Effect<A | Conflicted, StepRefused> => {
	const refused = refusedIn(fact, context.flow);
	return refused === undefined
		? Effect.succeed(answered<A>(fact))
		: Effect.fail(refused);
};

type AnyStepOptions = StepOptions | AbandonOptions | PlainOptions;

export const stepDeadline = (
	given: Duration.Input | undefined,
): Duration.Duration | undefined => {
	if (given === undefined) return STEP_TIMEOUT;
	const deadline = Option.filter(
		Duration.fromInput(given),
		Duration.isPositive,
	);
	return Option.isSome(deadline) ? deadline.value : undefined;
};

/** Detached, and not waited for at the deadline: an effect that ignores its interruption would hold the run. */
const within = <A, E, R>(
	effect: Effect.Effect<A, E, R>,
	after: Duration.Duration,
	flow: string,
	step: string,
): Effect.Effect<A, E, R> =>
	Effect.uninterruptibleMask((restore) =>
		Effect.gen(function* () {
			const fiber = yield* Effect.forkDetach(restore(effect), {
				startImmediately: true,
			});
			// Taken with no timer, so that a step whose effect does not wait yields to no other fiber of the pass.
			const answered = fiber.pollUnsafe();
			if (answered !== undefined) return yield* answered;
			const ended = yield* restore(
				Fiber.await(fiber).pipe(Effect.timeoutOption(after)),
			).pipe(Effect.onInterrupt(() => Fiber.interrupt(fiber)));
			if (Option.isNone(ended)) {
				fiber.interruptUnsafe();
				return yield* Effect.die(
					new StepTimedOut({ flow, step, after: Duration.toMillis(after) }),
				);
			}
			return yield* ended.value;
		}),
	);

const answerOf = <A, E, R>(
	context: Context,
	name: string,
	effect: Effect.Effect<StepAnswer<A>, E, R>,
	options: AnyStepOptions | undefined,
	onRefused: ((refusal: Refusal) => A) | undefined,
): Effect.Effect<
	A | Conflicted,
	E | Refused<R> | StepFailed | StepRefused | Waiting | StaleWrite | StoreError,
	Exclude<R, Writes> | Engine
> =>
	Effect.gen(function* () {
		const ruled = options !== undefined && "onConflict" in options;
		if (ruled && options.onConflict !== "abandon") {
			return yield* Effect.die(
				new Error(
					`step ${name}: onConflict must be "abandon", not ${JSON.stringify(options.onConflict)}`,
				),
			);
		}
		const final = (options as { readonly final?: unknown } | undefined)?.final;
		if (final !== undefined) {
			if (final !== true) {
				return yield* Effect.die(
					new Error(
						`step ${name}: final must be true, not ${describeTagged(final)}`,
					),
				);
			}
			if ((options as { readonly attempts?: unknown }).attempts === undefined) {
				return yield* Effect.die(
					new Error(
						`step ${name}: final is given without attempts; next: give attempts, the number of times the effect is tried`,
					),
				);
			}
			let names = finals.get(context);
			if (names === undefined) {
				names = new Set();
				finals.set(context, names);
			}
			names.add(name);
		}
		let deadline = context.stepTimeout;
		if (options?.timeout !== undefined) {
			const after = Option.filter(
				Duration.fromInput(options.timeout),
				Duration.isPositive,
			);
			if (Option.isNone(after)) {
				return yield* Effect.die(
					new Error(
						`step ${name}: timeout must be a positive duration, not ${describeTagged(options.timeout)}`,
					),
				);
			}
			deadline = after.value;
		}
		const staged = opened(`step "${name}" of ${context.flow}`, effect);
		const bounded = billing(
			context,
			name,
			Duration.isFinite(deadline)
				? within(staged, deadline, context.flow, name)
				: staged,
		);
		const tries =
			options === undefined ||
			!("attempts" in options) ||
			(ruled && options.attempts === undefined)
				? undefined
				: { attempts: (options as StepOptions).attempts };
		const abandon = ruled;
		const loose = tries === undefined;
		const done = find(context.journal.facts, "step_completed", "step", name);
		const failed = failureOf(context, name, loose);
		if (
			loose &&
			failed &&
			(!context.replay || isCarried(failed)) &&
			(done === undefined ||
				positionOf(context.journal.facts, failed) <
					positionOf(context.journal.facts, done))
		) {
			return yield* failRecorded(context, name, failed);
		}
		if (done && (!context.replay || isCarried(done))) {
			reach(context, done);
			return yield* answerFrom<A>(context, done);
		}
		if (context.replay) {
			if (failed && isCarried(failed)) {
				reach(context, failed);
				return yield* Effect.fail(failedFrom(failed));
			}
			const held = yield* placeOf(context, name);
			if (held?.kind === "step_completed" && held.payload.step === name) {
				reach(context, held);
				return yield* answerFrom<A>(context, held);
			}
			if (
				held?.kind === "step_failed" &&
				held.payload.step === name &&
				isCaught(held) === loose
			) {
				if (loose) return yield* failRecorded(context, name, held);
				reach(context, held);
				return yield* Effect.fail(failedFrom(held));
			}
			return yield* missStep(context, name, held);
		}
		const read: RoleCell = {};
		const commit = (ran: Ran<StepAnswer<A>> & Billing) =>
			committed(context, name, ran, read, abandon, onRefused);
		if (tries !== undefined) {
			return yield* attempt(name, bounded, tries, read, commit);
		}
		return yield* tryOf(
			context,
			Effect.gen(function* () {
				yield* stepBegun(context, name, read);
				const landed = yield* commit(yield* bounded);
				return "refused" in landed
					? yield* Effect.fail(landed.refused as Refused<R> | StoreError)
					: landed.answer;
			}).pipe(Effect.catch((error) => failLive(context, name, error))),
		);
	});

interface Ran<A> {
	readonly answer: A;
	readonly staged: ReadonlyArray<Recorded | Staged>;
}

interface Billing {
	readonly bill: NonNullable<(typeof Bill)["Service"]>;
}

const billing = <A, E, R>(
	context: Context,
	name: string,
	effect: Effect.Effect<Ran<A>, E, R>,
): Effect.Effect<Ran<A> & Billing, E, R> =>
	Effect.flatMap(PricedAt, (pricedAt) => {
		const bill: Billing["bill"] = { open: [], lost: [] };
		return effect.pipe(
			Effect.provideService(Bill, bill),
			Effect.provideService(CallInstant, pricedAt?.(name)),
			Effect.onExit((exit) =>
				Exit.isSuccess(exit)
					? Effect.void
					: keepBilled(context, name, [...bill.lost, ...bill.open]),
			),
			Effect.map((ran) => ({ ...ran, bill })),
		);
	});

const besides = (
	open: ReadonlyArray<Billed>,
	cost: StepCost | undefined,
): ReadonlyArray<Billed> => {
	if (cost === undefined) return open;
	const same = open.findLastIndex((call) => isDeepStrictEqual(call.cost, cost));
	return open.toSpliced(same, 1);
};

type Committed<A> =
	| { readonly answer: A | Conflicted }
	| { readonly refused: Refusal | StoreError };

const opened = <A, E, R>(
	of: string,
	effect: Effect.Effect<A, E, R>,
): Effect.Effect<Ran<A>, E, Exclude<R, Writes>> =>
	Effect.suspend(() => {
		const staged: Array<Recorded | Staged> = [];
		const unit = unitOfWork(of, staged);
		return effect.pipe(
			Effect.provideService(Writes, unit.writes),
			Effect.ensuring(unit.close),
			Effect.map((answer) => ({ answer, staged })),
		);
	});

const isRan = (write: {
	readonly entityId: string;
	readonly facts: ReadonlyArray<NewFact>;
}): boolean =>
	isRequestId(write.entityId) &&
	write.facts.length > 0 &&
	write.facts.every((fact) => fact.type === "request_ran");

const committed = <A>(
	context: Context,
	name: string,
	{ answer, staged, bill }: Ran<StepAnswer<A>> & Billing,
	read: RoleCell,
	abandon: boolean,
	onRefused: ((refusal: Refusal) => A) | undefined,
): Effect.Effect<Committed<A>, StaleWrite | StoreError, Engine> => {
	let calls: ReadonlyArray<Billed> =
		answer.cost === undefined ? [] : [{ type: LOST, cost: answer.cost }];
	const keep = (unsure: boolean) =>
		Effect.suspend(() => {
			const kept = calls;
			calls = [];
			return keepBilled(context, name, kept, unsure);
		});
	return Effect.gen(function* () {
		yield* keepBilled(context, name, [
			...bill.lost,
			...besides(bill.open, answer.cost),
		]);
		const { record: recorded, statements } = split(staged);
		const writes = yield* writesOf(context, name, recorded);
		const following = nextSegment(context.id as FlowId);
		const next = recorded.some(
			(write) =>
				write.entityId === following && write.facts[0]?.type === "flow_started",
		)
			? following
			: undefined;
		const kept = {
			...readsOf(answer.reads),
			...(answer.cost === undefined ? {} : { cost: answer.cost }),
			...(answer.instructions === undefined
				? {}
				: { instructions: answer.instructions }),
			...(answer.erased === undefined ? {} : { erased: answer.erased }),
			...roleKept(context, read),
		};
		const whose =
			answer.whose === "starter" ? personIn(context.by) : answer.whose;
		const landed = yield* Effect.result(
			record(
				[
					{
						type: "step_completed",
						step: name,
						result: answer.result,
						worker: context.worker,
						entities: entitiesOf(recorded),
						...(whose === undefined ? {} : { whose }),
						...kept,
					},
				],
				writes,
				fromOf,
				statements,
				next === undefined
					? undefined
					: { type: "flow_closed", to: next, worker: context.worker },
			),
		);
		if (landed._tag === "Success") {
			const [written] = landed.success;
			if (written) reach(context, written);
			if (next !== undefined) passOf(context).closed = next;
			return { answer: storable(answer.result) };
		}
		const failure = landed.failure;
		const paid = (failure: StoreError, kept: boolean): StoreError => {
			if (answer.cost === undefined) return failure;
			const { model, input, output } = answer.cost;
			return new StoreError({
				cause: new Error(
					`step "${name}" answered and its record was not written; its cost (${model}, ${input} input and ${output} output tokens) is ${kept ? "recorded" : "not recorded"}`,
					{ cause: failure.cause },
				),
			});
		};
		const refusal = statementRefusal(failure);
		if (refusal !== undefined && onRefused === undefined) {
			const kept = yield* keep(false);
			return {
				refused:
					staged.length > 0 ? refusal : paid(failure as StoreError, kept),
			};
		}
		if (refusal !== undefined && onRefused !== undefined) {
			const result = onRefused(refusal);
			const spent = recorded.filter(isRan);
			const [written] = yield* record(
				[
					{
						type: "step_completed",
						step: name,
						result,
						worker: context.worker,
						entities: entitiesOf(spent),
						...kept,
					},
				],
				writes.filter(isRan),
				fromOf,
			);
			if (written) reach(context, written);
			return { answer: storable(result) };
		}
		if (failure instanceof StoreError) {
			return yield* Effect.fail(paid(failure, yield* keep(true)));
		}
		if (!(failure instanceof StaleWrite) || failure.entityId === context.id) {
			return yield* Effect.fail(failure);
		}
		const { entityId, seq } = failure;
		const fence = strategyOf(
			recorded.find((write) => write.entityId === entityId) ?? {
				entityId,
				facts: [],
			},
		);
		if (fence === "new") {
			return yield* Effect.die(
				new TakenId({ flow: context.flow, step: name, entityId }),
			);
		}
		if (abandon && fence === "fresh") {
			const [written] = yield* record([
				{
					type: "step_completed",
					step: name,
					result: null,
					worker: context.worker,
					entities: [],
					abandoned: { entityId, seq },
					...kept,
				},
			]);
			if (written) reach(context, written);
			return { answer: new Conflicted({ entityId, seq }) };
		}
		return yield* Effect.fail(new StaleWrite({ entityId, seq, step: name }));
	}).pipe(
		Effect.onExit((exit) =>
			Exit.isSuccess(exit)
				? Effect.void
				: keep(!(Cause.squash(exit.cause) instanceof StaleWrite)),
		),
	);
};

const stepStarted = (
	context: Context,
	name: string,
): Effect.Effect<ReadonlyArray<JournalFact>, StaleWrite | StoreError, Engine> =>
	record([{ type: "step_started", step: name, worker: context.worker }]);

type RoleCell = { role?: string | null };

const gates = new WeakMap<Context, Gate>();

export const roleRecorded = (
	facts: ReadonlyArray<Pick<JournalFact, "seq" | "kind" | "payload">>,
	seq = Number.POSITIVE_INFINITY,
): { readonly role: string | null } | undefined => {
	const recorded = facts.filter(
		(fact) =>
			fact.kind === "step_completed" && Object.hasOwn(fact.payload, "role"),
	);
	const near =
		recorded.findLast((fact) => fact.seq <= seq) ??
		recorded.find((fact) => fact.seq > seq);
	if (near === undefined) return undefined;
	const { role } = near.payload;
	return { role: typeof role === "string" ? role : null };
};

const roleKept = (
	context: Context,
	read: RoleCell,
): { readonly role?: string | null } => {
	if (!Object.hasOwn(read, "role")) return {};
	const role = read.role ?? null;
	return roleRecorded(context.journal.facts)?.role === role ? {} : { role };
};

const stepBegun = (
	context: Context,
	name: string,
	read: RoleCell,
	started = false,
): Effect.Effect<void, StepRefused | StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		if (!started) yield* stepStarted(context, name);
		const gate = gates.get(context);
		if (gate === undefined) return;
		const asked = yield* Effect.result(
			opened(
				`the may of ${context.flow}`,
				gate.pipe(Effect.provideService(RoleRead, read)),
			),
		);
		if (asked._tag === "Success") {
			const { answer, staged } = asked.success;
			const kept = answer as Partial<StepAnswer<unknown>> | undefined;
			if (staged.length > 0 || kept?.cost !== undefined) {
				return yield* Effect.die(
					new Error(
						`flow ${context.flow}: its may wrote or spent in step "${name}", which no step records; next: let may ask a service that writes and spends nothing`,
					),
				);
			}
			return;
		}
		const { reason, next } = asked.failure;
		const [written] = yield* record([
			{
				type: "step_completed",
				step: name,
				result: null,
				worker: context.worker,
				entities: [],
				refused: { reason, next },
				...roleKept(context, read),
			},
		]);
		if (written) reach(context, written);
		return yield* Effect.fail(
			new StepRefused({ flow: context.flow, step: name, reason, next }),
		);
	});

const failedFrom = (fact: JournalFact): StepFailed =>
	new StepFailed({
		step: String(fact.payload.step),
		attempts: Number(fact.payload.attempts),
		error: String(fact.payload.error),
	});

const failureItself = (words: string): string =>
	words.split("; next: ", 1)[0] as string;

export const sameFailure = (one: unknown, other: string): boolean =>
	typeof one === "string" && failureItself(one) === failureItself(other);

export const failureWords = (
	fact: JournalFact,
	flow: string,
): string | undefined => {
	if (fact.kind === "step_failed") {
		return isCaught(fact) ? undefined : describeError(failedFrom(fact));
	}
	if (fact.kind === "guard_refused") {
		return describeError(
			new GuardRefused({
				name: String(fact.payload.name),
				reason: String(fact.payload.reason),
				...(fact.payload.timedOut === true ? { timedOut: true as const } : {}),
			}),
		);
	}
	const refused = refusedIn(fact, flow);
	return refused === undefined ? undefined : describeError(refused);
};

const attempt = <A, E, R>(
	name: string,
	effect: Effect.Effect<Ran<StepAnswer<A>> & Billing, E, R>,
	options: StepOptions,
	read: RoleCell,
	commit: (
		ran: Ran<StepAnswer<A>> & Billing,
	) => Effect.Effect<Committed<A>, StaleWrite | StoreError, Engine>,
): Effect.Effect<
	A | Conflicted,
	StepFailed | StepRefused | Waiting | StaleWrite | StoreError,
	R | Engine
> =>
	Effect.gen(function* () {
		const { attempts } = options;
		if (!Number.isInteger(attempts) || attempts < 1) {
			return yield* Effect.die(
				new Error(
					`step ${name}: attempts must be an integer of at least 1, not ${String(attempts)}`,
				),
			);
		}
		const context = yield* FlowContext;
		const bound = resumedBounds(context.journal.facts).get(name) ?? 0;
		const failed = failureOf(context, name, false);
		if (failed) {
			reach(context, failed);
			return yield* Effect.fail(failedFrom(failed));
		}
		const tried = context.journal.facts.filter(
			(fact) =>
				fact.kind === "step_attempted" &&
				fact.payload.step === name &&
				fact.seq > bound,
		);
		let k = tried.length + 1;
		let last = tried.at(-1);
		let begun = false;
		const once = Effect.gen(function* () {
			yield* stepBegun(context, name, read, begun);
			begun = true;
			const result = yield* Effect.result(effect);
			let failure: unknown;
			if (result._tag === "Success") {
				const landed = yield* commit(result.success);
				if (!("refused" in landed)) return landed;
				failure = statementRefusal(landed.refused) ?? landed.refused;
			} else failure = result.failure;
			const error =
				failure instanceof LastAttempt
					? storableText(String(failure.error))
					: describeError(failure);
			const attempted: NewFact = {
				type: "step_attempted",
				step: name,
				attempt: k,
				error,
			};
			if (k < attempts && !(failure instanceof LastAttempt)) {
				const [written] = yield* record([attempted]);
				if (written) reach(context, written);
				last = written;
				k += 1;
				return undefined;
			}
			const written = yield* record([
				attempted,
				{ type: "step_failed", step: name, attempts: k, error },
			]);
			const end = written.at(-1);
			if (end) reach(context, end);
			return yield* Effect.fail(
				new StepFailed({ step: name, attempts: k, error }),
			);
		});
		for (;;) {
			if (last !== undefined && context.interval !== undefined) {
				yield* until(context, retryAt(last.at, k - 1), name);
			}
			const landed = yield* tryOf(context, once);
			if (landed !== undefined) return landed.answer;
		}
	});

const until = (
	context: Context,
	deadline: number,
	name: string,
): Effect.Effect<void, Waiting | StoreError> =>
	Effect.gen(function* () {
		const stop =
			(yield* Stepping) === undefined ? stops.get(context) : undefined;
		for (;;) {
			if (stop !== undefined && isTold(stop)) return yield* leave(stop);
			const left = deadline - (yield* context.store.clock);
			if (left <= 0) return;
			if (context.interval !== undefined && left > context.interval) {
				return yield* Effect.fail(new Waiting({ id: context.id, name }));
			}
			const slept = Effect.sleep(Duration.millis(left));
			yield* stop === undefined
				? slept
				: Effect.raceFirst(slept, Deferred.await(stop.told));
		}
	});

export const wait = <const N>(
	written: Fixed<N>,
	duration: Duration.Input,
	options?: Keyed,
): Effect.Effect<
	void,
	WaitsOverlap | Waiting | StaleWrite | StoreError,
	Engine
> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const name = yield* nameFor("timer", written, options);
		const keep = yield* begin(context, name);
		yield* timer(context, name, duration);
		release(context, keep);
	});

const timer = (
	context: Context,
	name: string,
	duration: Duration.Input,
): Effect.Effect<void, Waiting | StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		const facts = context.journal.facts;
		const k = occurrence(context, "waits", name);
		const passed = named(facts, "wait_ended", name)[k - 1];
		if (passed && (!context.replay || isCarried(passed))) {
			reach(context, passed);
			return;
		}
		if (context.replay) {
			const started = nextPassed(context);
			if (
				started?.kind !== "wait_started" ||
				started.payload.name !== name ||
				waitKind(started) !== "timer"
			) {
				return yield* miss(context, `wait ${name}`, started, {
					type: "wait_started",
					name,
					until: 0,
				});
			}
			reach(context, started);
			const ended = nextPassed(context);
			if (ended?.kind !== "wait_ended" || ended.payload.name !== name) {
				return yield* miss(context, `the end of wait ${name}`, ended, {
					type: "wait_ended",
					name,
				});
			}
			reach(context, ended);
			return;
		}
		const started = openedAt(facts, name, k);
		let deadline: number;
		if (started) {
			deadline = Number(started.payload.until);
			reach(context, started);
		} else {
			const until = leftOpen(facts, name, "timer")?.until;
			deadline =
				typeof until === "number"
					? until
					: (yield* context.store.clock) + Duration.toMillis(duration);
			const [written] = yield* record([
				{ type: "wait_started", name, until: deadline, worker: context.worker },
			]);
			if (written) reach(context, written);
		}
		yield* until(context, deadline, name);
		const [written] = yield* record([
			{ type: "wait_ended", name, worker: context.worker },
		]);
		if (written) reach(context, written);
	});

const replayWait = (
	context: Context,
	name: string,
	kind: "signal" | "guard",
): Effect.Effect<JournalFact, StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		const k = occurrence(context, "waits", name);
		const passed = named(context.journal.facts, "wait_ended", name)[k - 1];
		if (passed && isCarried(passed)) {
			reach(context, passed);
			return passed;
		}
		const started = nextPassed(context);
		if (
			started?.kind !== "wait_started" ||
			started.payload.name !== name ||
			waitKind(started) !== kind
		) {
			return yield* miss(context, `${kind} wait ${name}`, started, {
				type: "wait_started",
				name,
				kind,
			});
		}
		reach(context, started);
		const ended = nextPassed(context);
		if (ended?.kind !== "wait_ended" || ended.payload.name !== name) {
			return yield* miss(context, `the end of wait ${name}`, ended, {
				type: "wait_ended",
				name,
			});
		}
		reach(context, ended);
		return ended;
	});

interface Causes {
	readonly or: ReadonlyArray<string>;
	readonly within: number | undefined;
	readonly fresh?: boolean | undefined;
	readonly from?: string | undefined;
}

const NO_CAUSES: Causes = { or: [], within: undefined };

const withUntil = (started: NewFact, until: number): NewFact => {
	const { worker, ...rest } = started;
	return { ...rest, until, worker };
};

const withAbove = (started: NewFact, above: number): NewFact => {
	const { worker, ...rest } = started;
	return { ...rest, above, worker };
};

const awaitSignal = (
	name: string,
	started: NewFact,
	also: (payload: unknown) => ReadonlyArray<NewFact> = () => [],
	causes: Causes = NO_CAUSES,
	atDeadline: () => ReadonlyArray<NewFact> = () => [],
): Effect.Effect<JournalFact, Waiting | StaleWrite | StoreError, Engine> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const facts = context.journal.facts;
		const k = occurrence(context, "waits", name);
		const ended = named(facts, "wait_ended", name)[k - 1];
		if (ended) {
			reach(context, ended);
			return ended;
		}
		const opened = openedAt(facts, name, k);
		if (opened) reach(context, opened);
		const from = opened
			? typeof opened.payload.from === "string"
				? opened.payload.from
				: undefined
			: causes.from;
		const wait = { name, or: causes.or, from };
		// `above` is read before the inbox is: a signal landing between the two is above it, and taken.
		const left = opened
			? undefined
			: leftOpen(facts, name, waitKind({ payload: started }));
		const above =
			opened !== undefined || causes.fresh !== true
				? 0
				: left === undefined
					? yield* context.store.highest(inboxOf(context.id))
					: Number(left.above ?? 0);
		const bounds = new Map<string, number>();
		for (const each of namesOf(wait)) {
			bounds.set(each, boundOf(facts, each));
		}
		for (const each of freshNamesOf(wait)) {
			bounds.set(each, Math.max(bounds.get(each) ?? 0, above));
		}
		let deadline: number | undefined;
		let clock: number | undefined;
		let opens = above > 0 ? withAbove(started, above) : started;
		if (opened) {
			const until = opened.payload.until;
			deadline = typeof until === "number" ? until : undefined;
		} else if (causes.within !== undefined) {
			if (typeof left?.until === "number") deadline = left.until;
			else {
				clock = yield* context.store.clock;
				deadline = clock + causes.within;
			}
			opens = withUntil(opens, deadline);
		}
		const first = yield* firstOf(
			context.store,
			inboxOf(context.id),
			[...bounds],
			(fact) => takes(wait, bounds, fact),
		);
		const received =
			first !== undefined &&
			deadline !== undefined &&
			first.recordedAt.getTime() >= deadline
				? undefined
				: first;
		const writes: Array<NewFact> = opened ? [] : [opens];
		if (received !== undefined) {
			const payload = received.payload.payload;
			const took = received.payload.name;
			const sender = partyIn(received.payload.from);
			writes.push(
				{
					type: "wait_ended",
					name,
					signal: received.seq,
					...(took === name ? {} : { took }),
					...(name === EVERY ? {} : { payload }),
					...(name === EVERY || sender === undefined ? {} : { from: sender }),
					worker: context.worker,
				},
				...also(payload),
			);
		} else if (
			deadline !== undefined &&
			(clock ?? (yield* context.store.clock)) >= deadline
		) {
			writes.push(
				{
					type: "wait_ended",
					name,
					timedOut: true,
					worker: context.worker,
				},
				...atDeadline(),
			);
		}
		if (writes.length > 0) {
			const written = yield* record(writes);
			const end = written.find((fact) => fact.kind === "wait_ended");
			if (end) {
				reach(context, end);
				return end;
			}
			const [opening] = written;
			if (opening) reach(context, opening);
		}
		return yield* Effect.fail(new Waiting({ id: context.id, name }));
	});

export const nextMessage = (): Effect.Effect<
	number,
	WaitsOverlap | Waiting | StaleWrite | StoreError,
	Engine
> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const keep = yield* begin(context, EVERY);
		const ended = context.replay
			? yield* replayWait(context, EVERY, "signal")
			: yield* awaitSignal(EVERY, {
					type: "wait_started",
					name: EVERY,
					kind: "signal",
					worker: context.worker,
				});
		release(context, keep);
		return Number(ended.payload.signal);
	});

const listed = (
	context: Context,
	name: string,
): Effect.Effect<void, UnlistedWait | ReservedWait> =>
	name === RETRY
		? Effect.fail(new ReservedWait({ flow: context.flow, name }))
		: Object.hasOwn(context.waits, name)
			? Effect.void
			: Effect.fail(new UnlistedWait({ flow: context.flow, name }));

export interface WaitOptions {
	readonly or?: ReadonlyArray<string>;
	readonly within?: Duration.Input | undefined;
	readonly fresh?: boolean;
	readonly from?: string | undefined;
}

export type WaitEnd<A = unknown> =
	| {
			readonly took: string;
			readonly payload: A;
			readonly from?: PartyId | undefined;
	  }
	| { readonly timedOut: true };

export type ChildEnd =
	| { readonly ended: "completed"; readonly result: unknown }
	| { readonly ended: "failed"; readonly error: string };

const CHILD_END = Schema.Union([
	Schema.Struct({ ended: Schema.Literal("completed"), result: Schema.Unknown }),
	Schema.Struct({ ended: Schema.Literal("failed"), error: Schema.String }),
]);

type WaitFailure =
	| UnlistedWait
	| ReservedWait
	| WaitsOverlap
	| Waiting
	| PayloadUnread
	| StaleWrite
	| StoreError;

export function waitFor<A = unknown>(
	name: string,
): Effect.Effect<A, WaitFailure, Engine>;
export function waitFor<A = unknown>(
	name: string,
	options: Omit<WaitOptions, "from"> & { readonly from?: undefined },
): Effect.Effect<WaitEnd<A>, WaitFailure, Engine>;
export function waitFor<A = unknown>(
	name: string,
	options: WaitOptions,
): Effect.Effect<WaitEnd<A> | ChildEnd, WaitFailure, Engine>;
export function waitFor<A = unknown>(
	name: string,
	options?: WaitOptions,
): Effect.Effect<A | WaitEnd<A> | ChildEnd, WaitFailure, Engine> {
	return Effect.gen(function* () {
		const context = yield* FlowContext;
		yield* listed(context, name);
		const or = options?.or ?? [];
		for (const other of or) yield* listed(context, other);
		const from = options?.from;
		if (from !== undefined && (typeof from !== "string" || from === "")) {
			return yield* Effect.die(
				new Error(`waitFor ${name}: from must be a flow's id`),
			);
		}
		const within =
			options?.within === undefined
				? undefined
				: Duration.toMillis(options.within);
		const keep = yield* begin(context, name);
		const ended = context.replay
			? yield* replayWait(context, name, "signal")
			: yield* awaitSignal(
					name,
					{
						type: "wait_started",
						name,
						kind: "signal",
						...(or.length > 0 ? { or: [...or] } : {}),
						...(from === undefined ? {} : { from }),
						worker: context.worker,
					},
					undefined,
					{ or, within, fresh: options?.fresh, from },
				);
		release(context, keep);
		const taken = takenOf(ended);
		const timedOut = ended.payload.timedOut === true;
		const end = from === undefined ? undefined : endedSignal(from);
		if (
			context.replay &&
			!isCarried(ended) &&
			((typeof taken === "string" &&
				taken !== name &&
				taken !== end &&
				!or.includes(taken)) ||
				(timedOut && within === undefined))
		) {
			return yield* miss(context, `the end of wait ${name}`, ended, {
				type: "wait_ended",
				name,
			});
		}
		if (timedOut) return { timedOut: true as const };
		const took = String(taken);
		const read = readPayload(
			took === end ? CHILD_END : context.waits[took]?.payload,
			ended.payload.payload,
		);
		if ("issues" in read) {
			const { signal } = ended.payload;
			return yield* Effect.fail(
				new PayloadUnread({
					flow: context.flow,
					name: took,
					signal: typeof signal === "number" ? signal : 0,
					issues: read.issues,
				}),
			);
		}
		if (took === end) return read.value as ChildEnd;
		const payload = read.value as A;
		const sender = partyIn(ended.payload.from);
		return options === undefined
			? payload
			: sender === undefined
				? { took, payload }
				: { took, payload, from: sender };
	});
}

const TYPED = { waitFor };

export type GuardAnswer = { readonly pass: true } | { readonly pause: string };

export const GuardVerdict = Schema.Union([
	Schema.Struct({ pass: Schema.Literal(true) }),
	Schema.Struct({ pass: Schema.Literal(false), reason: Schema.String }),
]);
export type GuardVerdict = typeof GuardVerdict.Type;

export const pass: GuardAnswer = { pass: true };

export const pause = (reason: string): GuardAnswer => ({ pause: reason });

const passes = (verdict: unknown): boolean =>
	typeof verdict === "object" &&
	verdict !== null &&
	(verdict as { readonly pass?: unknown }).pass === true;

const reasonOf = (verdict: unknown, paused: string): string => {
	const reason =
		typeof verdict === "object" && verdict !== null
			? (verdict as { readonly reason?: unknown }).reason
			: undefined;
	return typeof reason === "string" ? reason : paused;
};

export interface GuardOptions {
	readonly within?: Duration.Input;
}

export const guard = <E, R, const N>(
	written: Fixed<N>,
	check: Effect.Effect<GuardAnswer, E, R>,
	options?: GuardOptions,
): Effect.Effect<
	void,
	| E
	| Refused<R>
	| UnlistedWait
	| ReservedWait
	| WaitsOverlap
	| Waiting
	| GuardRefused
	| RepeatedStep
	| StepRefused
	| StaleWrite
	| StoreError,
	Exclude<R, Writes> | Engine
> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const name = yield* nameFor("guard", written);
		yield* listed(context, name);
		yield* own(context, "guard", name);
		const k = occurrence(context, "guards", name);
		const answer = yield* stepAs(
			k === 1 ? name : `${name}${POSITION_SEPARATOR}${k}`,
			Effect.map(check, (result) => ({ result })),
		);
		if (!("pause" in answer)) return;
		const reason = String(answer.pause);
		const within =
			options?.within === undefined
				? undefined
				: Duration.toMillis(options.within);
		const keep = yield* begin(context, name);
		if (context.replay) {
			const ended = yield* replayWait(context, name, "guard");
			release(context, keep);
			const timedOut = ended.payload.timedOut === true;
			if (timedOut && within === undefined && !isCarried(ended)) {
				return yield* miss(context, `the end of wait ${name}`, ended, {
					type: "wait_ended",
					name,
				});
			}
			if (passes(ended.payload.payload)) return;
			const held = isCarried(ended)
				? refusalAfter(context.journal.facts, name, ended)
				: nextPassed(context);
			if (held?.kind !== "guard_refused" || held.payload.name !== name) {
				return yield* miss(context, `the refusal of guard ${name}`, held, {
					type: "guard_refused",
					name,
					reason,
				});
			}
			reach(context, held);
			return yield* Effect.fail(
				new GuardRefused({
					name,
					reason: String(held.payload.reason),
					...(timedOut ? { timedOut: true as const } : {}),
				}),
			);
		}
		const ended = yield* awaitSignal(
			name,
			{
				type: "wait_started",
				name,
				kind: "guard",
				reason,
				worker: context.worker,
			},
			(verdict) =>
				passes(verdict)
					? []
					: [
							{
								type: "guard_refused",
								name,
								reason: reasonOf(verdict, reason),
							},
						],
			{ or: [], within, fresh: true },
			() => [{ type: "guard_refused", name, reason, timedOut: true }],
		);
		release(context, keep);
		if (passes(ended.payload.payload)) return;
		const refused = refusalAfter(context.journal.facts, name, ended);
		if (refused) reach(context, refused);
		return yield* Effect.fail(
			new GuardRefused({
				name,
				reason: refused
					? String(refused.payload.reason)
					: reasonOf(ended.payload.payload, reason),
				...(ended.payload.timedOut === true ? { timedOut: true as const } : {}),
			}),
		);
	});

export interface RunOptions<I> {
	readonly store: Store;
	readonly id: string;
	readonly input: I;
	readonly worker: string;
	readonly followers?: Followers | undefined;
	readonly files?: FileStore | undefined;
	readonly from?: From | undefined;
	readonly by?: PartyId | undefined;
	readonly cut?: ReadonlyArray<string> | undefined;
	readonly interval?: Duration.Input | undefined;
	readonly stepTimeout?: Duration.Input | undefined;
}

export const startedFrom = (value: unknown): From | undefined => {
	if (typeof value !== "object" || value === null) return undefined;
	const { page, entity, tools } = value as Record<string, unknown>;
	if (typeof page !== "string") return undefined;
	return {
		page,
		...(typeof entity === "string" ? { entity } : {}),
		...(Array.isArray(tools)
			? {
					tools: tools.filter(
						(name): name is string => typeof name === "string",
					),
				}
			: {}),
	};
};

export const startedCut = (
	value: unknown,
): ReadonlyArray<string> | undefined =>
	value === undefined
		? undefined
		: Array.isArray(value)
			? value.filter((name): name is string => typeof name === "string")
			: [];

const ends = (context: Context, error: unknown): boolean =>
	(error instanceof StepFailed &&
		finals.get(context)?.has(error.step) === true) ||
	error instanceof StepRefused ||
	error instanceof GuardRefused ||
	error instanceof ThreadPassed;

const endedBefore = (error: unknown): boolean =>
	error instanceof StepFailed ||
	error instanceof GuardRefused ||
	error instanceof UnlistedWait ||
	error instanceof ReservedWait ||
	error instanceof RepeatedStep ||
	error instanceof ThreadPassed;

export type Mistake =
	| UnlistedWait
	| ReservedWait
	| RepeatedStep
	| UnfixedName
	| WaitsOverlap
	| WaitForked
	| LeftBehind;

export const isMistake = (error: unknown): error is Mistake =>
	error instanceof UnlistedWait ||
	error instanceof ReservedWait ||
	error instanceof RepeatedStep ||
	error instanceof UnfixedName ||
	error instanceof WaitsOverlap ||
	error instanceof WaitForked ||
	error instanceof LeftBehind;

const holds = (context: Context, error: unknown): boolean =>
	(error instanceof StepFailed && !ends(context, error)) || isMistake(error);

export const runFlow = <I, A, E>(
	definition: Flow<I, A, E>,
	options: RunOptions<I>,
): ReturnType<typeof runPass<I, A, E>> =>
	Effect.suspend(() => {
		let ended: { readonly step: string; readonly head: number } | undefined;
		return runPass(definition, options, (step, head) => {
			ended = { step, head };
		}).pipe(
			Effect.tapCause((cause) => {
				const error = Cause.squash(cause);
				return ended === undefined || error instanceof FlowFailed
					? Effect.void
					: Effect.ignore(
							options.store.append([
								{
									entityId: options.id,
									facts: [
										{
											type: "run_failed",
											worker: options.worker,
											error: storableText(describeRun(error)),
											step: ended.step,
										},
									],
									after: ended.head,
								},
							]),
						);
			}),
		);
	});

export const runPass = <I, A, E>(
	definition: Flow<I, A, E>,
	options: RunOptions<I>,
	tell: EndedOf,
	stop?: RunStop,
): Effect.Effect<
	A,
	| E
	| Waiting
	| FlowFailed
	| VersionDiffers
	| BadFlowId
	| InputRefused
	| StaleWrite
	| StoreError
> =>
	Effect.gen(function* () {
		const stepTimeout = stepDeadline(options.stepTimeout);
		if (stepTimeout === undefined) {
			return yield* Effect.die(
				new Error(
					`runFlow ${options.id}: stepTimeout ${describeTagged(options.stepTimeout)} is not a positive duration; next: give one such as "30 minutes", or NO_STEP_TIMEOUT for none`,
				),
			);
		}
		const id = flowIdOf(options.id);
		if (id instanceof BadFlowId) return yield* Effect.fail(id);
		const rows = yield* options.store.load(id);
		const shown = visible(rows);
		const journal = {
			seq: rows.reduce((max, row) => Math.max(max, row.seq), 0),
			facts: laid(shown).map(journalFact),
		};
		const life = lifecycleOf(shown.map(journalFact));
		if (life.state === "ended") {
			if (life.how === "completed") return life.end.payload.result as A;
			if (life.how === "closed") return life.end.payload.to as A;
			return yield* Effect.fail(
				new FlowFailed({
					id,
					error: String(life.end.payload.error),
				}),
			);
		}
		const started = find(journal.facts, "flow_started");
		if (started && started.payload.flow !== definition.name) {
			return yield* Effect.die(
				new Error(
					`${id} is a ${String(started.payload.flow)} flow, not ${definition.name}`,
				),
			);
		}
		const problem = started
			? undefined
			: (startIdProblem(id) ??
				(rows.length === 0
					? undefined
					: `it holds ${rows.length} facts already, and a flow's journal opens with its flow_started`));
		if (problem !== undefined) {
			return yield* Effect.fail(new BadFlowId({ id, reason: problem }));
		}
		const start = started
			? undefined
			: yield* startOf(`runFlow ${id}`, id, {
					flow: definition.name,
					input: options.input,
					takes: definition.input,
					version: definition.version,
					from: options.from,
					by: options.by,
					cut: options.cut,
					listing: listingOf(definition),
				});
		let resume: Fact | undefined;
		if (life.state === "held") {
			const resumed = yield* withResume(options.store, id, life);
			if (resumed.state !== "resumed") {
				return yield* Effect.fail(new Waiting({ id, name: RETRY }));
			}
			resume = resumed.retry;
		}
		const recorded =
			started === undefined ? undefined : startedVersion(id, started);
		if (recorded !== undefined && recorded !== definition.version) {
			return yield* Effect.fail(
				new VersionDiffers({
					id,
					flow: definition.name,
					recorded,
					running: definition.version,
				}),
			);
		}
		const input = started
			? (started.payload.input as I)
			: storable(options.input);
		const context: Context = {
			id,
			worker: options.worker,
			store: options.store,
			journal,
			cursor: {
				index: started ? journal.facts.indexOf(started) : -1,
				at: started ? startedAt(started) : 0,
			},
			replay: false,
			interval:
				options.interval === undefined
					? undefined
					: Duration.toMillis(options.interval),
			stepTimeout,
			writes: yield* Semaphore.make(1),
			from: started ? startedFrom(started.payload.from) : options.from,
			cut: started ? startedCut(started.payload.cut) : options.cut,
			by: started ? partyIn(started.payload.by) : options.by,
			flow: definition.name,
			version: definition.version,
			waits: definition.waits,
			takes: definition.input,
		};
		if (stop !== undefined) {
			stops.set(context, stop);
			stop.keep = Effect.suspend(() => {
				const caught = handedOf(context).flatMap((each) => {
					const { write } = each;
					each.write = undefined;
					return write ?? [];
				});
				return caught.length === 0 ? Effect.void : record(caught);
			}).pipe(Effect.provideService(FlowContext, context), Effect.ignore);
		}
		const run = Effect.gen(function* () {
			yield* bodyOf(context);
			if (start !== undefined) {
				const [written] = yield* record([start]);
				if (written) reach(context, written);
			}
			if (resume !== undefined) {
				const by = partyIn(resume.payload.from);
				yield* record([
					{
						type: "flow_resumed",
						signal: resume.seq,
						...(by === undefined ? {} : { by }),
						worker: context.worker,
					},
				]);
			}
			if (definition.may !== undefined) {
				gates.set(context, definition.may(input as never));
			}
			const given =
				options.files === undefined
					? definition.body(input)
					: definition
							.body(input)
							.pipe(Effect.provideService(Files, options.files));
			const body =
				options.followers === undefined
					? given
					: given.pipe(
							Effect.provideService(Progress, options.followers.publish),
						);
			const result = yield* body.pipe(
				uncaught(context, tell),
				Effect.catchIf(
					(error) => ends(context, error),
					(error) =>
						Effect.gen(function* () {
							const described = describeError(error);
							yield* recordEnd(
								[
									{
										type: "flow_failed",
										error: described,
										worker: context.worker,
									},
								],
								yield* endWrites(context.store, id, parentOf(context), {
									ended: "failed",
									error: described,
								}),
								"it failed",
							);
							return yield* Effect.fail(
								new FlowFailed({ id, error: described }),
							);
						}),
				),
			);
			const closed = passOf(context).closed;
			if (closed !== undefined) return closed as A;
			yield* settled(context, "its end");
			yield* recordEnd(
				[{ type: "flow_completed", result, worker: context.worker }],
				yield* endWrites(context.store, id, parentOf(context), {
					ended: "completed",
					result: storable(result) ?? null,
				}),
				"it completed",
			);
			return storable(result);
		});
		return yield* run.pipe(Effect.provideService(FlowContext, context));
	});

export interface Replayed {
	readonly id: string;
	readonly divergence: string | undefined;
	readonly erased?: number;
	readonly words?: string;
}

export interface ReplayOptions {
	readonly store: Store;
	readonly id: string;
}

const bodysOwn = (facts: ReadonlyArray<Fact>): ReadonlyArray<Fact> => {
	const life = lifecycleOf(facts);
	return life.state === "ended" && isOutsideEnd(life.end)
		? facts.slice(0, facts.indexOf(life.end))
		: facts;
};

class ErasedRead extends Error {
	constructor(readonly seq: number) {
		super(`the text at ${seq} was erased`);
	}
}

const emptied = new WeakSet<object>();

const erasedAt = (seq: number): unknown => {
	const read = () => {
		throw new ErasedRead(seq);
	};
	const value = new Proxy({}, { get: read, has: read, ownKeys: read });
	emptied.add(value);
	return value;
};

const unreadable = (fact: JournalFact): JournalFact => {
	if (!fact.erased) return fact;
	const { kind, payload, seq } = fact;
	if (kind === "step_completed" && payload.result === null) {
		return { ...fact, payload: { ...payload, result: erasedAt(seq) } };
	}
	if (kind === "step_failed" && payload.failure === null) {
		return { ...fact, payload: { ...payload, failure: erasedAt(seq) } };
	}
	if (kind === "flow_started" && payload.input === null) {
		return { ...fact, payload: { ...payload, input: erasedAt(seq) } };
	}
	const end = payload.payload;
	if (kind === "wait_ended" && end === null) {
		return { ...fact, payload: { ...payload, payload: erasedAt(seq) } };
	}
	return kind === "wait_ended" &&
		isEndedSignal(String(payload.took ?? payload.name)) &&
		typeof end === "object" &&
		end !== null &&
		"result" in end &&
		end.result === null
		? {
				...fact,
				payload: { ...payload, payload: { ...end, result: erasedAt(seq) } },
			}
		: fact;
};

const erasedRead = (error: unknown): number | undefined =>
	error instanceof ErasedRead
		? error.seq
		: error instanceof Error && error.cause !== error
			? erasedRead(error.cause)
			: undefined;

export const replay = <I, A, E>(
	definition: Flow<I, A, E>,
	options: ReplayOptions,
): Effect.Effect<Replayed, StoreError> =>
	Effect.gen(function* () {
		const rows = yield* options.store.load(options.id);
		const { id, divergence, erased, words } = yield* replayOver(
			definition,
			options,
			rows,
		);
		return {
			id,
			divergence,
			...(erased === undefined ? {} : { erased }),
			...(words === undefined ? {} : { words }),
		};
	});

export const replayOver = <I, A, E>(
	definition: Flow<I, A, E>,
	options: ReplayOptions,
	rows: ReadonlyArray<Fact>,
): Effect.Effect<
	Replayed & {
		readonly live?: string;
		readonly exhausted?: Exhausted;
		readonly holds?: string;
		readonly unreached: ReadonlyArray<string>;
	},
	StoreError
> =>
	Effect.gen(function* () {
		const { id } = options;
		const own = bodysOwn(visible(rows));
		const held = laid(own);
		const facts = held.map(journalFact).map(unreadable);
		const wordsAt = (seq: number): string =>
			held
				.filter((fact) => fact.seq === seq)
				.map((fact) => erasureOf(fact, rows)?.words)
				.join();
		const asked = new Set<JournalFact>();
		const passed = () => ({
			id,
			divergence: undefined,
			unreached: facts
				.filter((fact) => isCarried(fact) && !asked.has(fact))
				.map(describeFact),
		});
		const against = (erased: number) => ({
			...passed(),
			erased,
			words: wordsAt(erased),
		});
		let handed = -1;
		const diverged = (divergence: string) => {
			const emptied = facts.slice(0, handed + 1).find((fact) => fact.erased);
			return {
				...passed(),
				divergence:
					emptied === undefined
						? divergence
						: `${divergence}; the body was handed ${emptied.kind} at ${emptied.seq}, ${wordsAt(emptied.seq)}, and may have gone another way for it`,
			};
		};
		const life = lifecycleOf(own.map(journalFact));
		const started = find(facts, "flow_started");
		if (started === undefined) return diverged(`${id} has no flow_started`);
		if (started.payload.flow !== definition.name) {
			return diverged(
				`${id} is a ${String(started.payload.flow)} flow, not ${definition.name}`,
			);
		}
		const flowId = flowIdOf(id);
		if (flowId instanceof BadFlowId) return diverged(flowId.message);
		const context: Context = {
			id: flowId,
			worker: "replay",
			store: readOnly(options.store),
			journal: {
				seq: rows.reduce((max, row) => Math.max(max, row.seq), 0),
				facts,
			},
			cursor: { index: facts.indexOf(started), at: startedAt(started) },
			replay: true,
			interval: undefined,
			stepTimeout: Duration.infinity,
			writes: yield* Semaphore.make(1),
			from: startedFrom(started.payload.from),
			cut: startedCut(started.payload.cut),
			by: partyIn(started.payload.by),
			flow: definition.name,
			version: definition.version,
			waits: definition.waits,
			takes: definition.input,
		};
		reached.set(context, asked);
		const { line, scheduler, clock } = lineFor(context, yield* Clock.Clock);
		lines.set(context, line);
		const exit = yield* Effect.exit(
			Effect.andThen(
				bodyOf(context),
				Effect.suspend(() => definition.body(started.payload.input as I)),
			).pipe(
				Effect.provideService(FlowContext, context),
				Effect.provideService(Clock.Clock, clock),
				Effect.provideService(Scheduler.Scheduler, scheduler),
			),
		);
		handed = context.cursor.index;
		if (Exit.isFailure(exit)) {
			const error = Cause.squash(exit.cause);
			if (error instanceof ReplayEnd) {
				const { asked: live, exhausted } = error;
				return {
					...passed(),
					live,
					...(exhausted === undefined ? {} : { exhausted }),
				};
			}
			if (error instanceof Divergence) return diverged(error.message);
			const read = erasedRead(error);
			if (read !== undefined) return against(read);
			const last = endedOf(context, error);
			if (last?.fact?.erased) return against(last.fact.seq);
			// Cut before it said that it ended of this failure: the next run runs that step again.
			if (
				last !== undefined &&
				life.state !== "ended" &&
				nextPassed(context) === undefined
			) {
				return { ...passed(), live: `step ${last.step}` };
			}
			const failed =
				life.state === "ended" && life.how === "failed" ? life.end : undefined;
			if (
				(ends(context, error) || endedBefore(error)) &&
				failed !== undefined &&
				(sameFailure(failed.payload.error, describeError(error)) ||
					failed.payload.error === storableText(describeTagged(error)) ||
					failed.erased) &&
				nextPassed(context) === undefined
			) {
				return failed.erased ? against(failed.seq) : passed();
			}
			if (
				holds(context, error) &&
				life.state !== "ended" &&
				nextPassed(context) === undefined
			) {
				return {
					...passed(),
					holds: `the body failed: ${describeError(error)}`,
				};
			}
			return diverged(
				`the body failed: ${error instanceof Error ? error.message : JSON.stringify(error)}`,
			);
		}
		const left = nextPassed(context);
		if (left !== undefined) {
			return diverged(
				`the body ended where the journal holds ${describeFact(left)}`,
			);
		}
		const completed =
			life.state === "ended" && life.how === "completed" ? life.end : undefined;
		const answered = Result.try(() => storable(exit.value));
		if (Result.isFailure(answered)) {
			const read = erasedRead(answered.failure);
			return read === undefined
				? yield* Effect.die(answered.failure)
				: against(read);
		}
		const result = answered.success;
		if (completed && !isDeepStrictEqual(result, completed.payload.result)) {
			if (completed.erased) return against(completed.seq);
			return diverged(
				`the result ${JSON.stringify(result)} is not the recorded ${JSON.stringify(completed.payload.result)}`,
			);
		}
		return passed();
	});

export const replayJournal = (
	store: Store,
	id: string,
	flows: ReadonlyArray<Flow<never, unknown, unknown>>,
): Effect.Effect<Replayed, StoreError> =>
	Effect.gen(function* () {
		const started = find(
			visible(yield* store.load(id)).map(journalFact),
			"flow_started",
		);
		if (started === undefined) {
			return { id, divergence: `${id} has no flow_started` };
		}
		const name = String(started.payload.flow);
		const definition = flows.find((candidate) => candidate.name === name);
		if (definition === undefined) {
			return {
				id,
				divergence: `no flow named ${name} among the flows given`,
			};
		}
		return yield* replay(definition, { store, id });
	});
