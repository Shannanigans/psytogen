import type { Duration, Semaphore } from "effect";
import { Clock, Context, Effect, Schema } from "effect";
import type { Recorded, StepCost } from "./flow.js";
import type { FlowId, PartyId } from "./id.js";
import type { JournalFact } from "./lifecycle.js";
import type { FileStore } from "./model.js";
import type { Staged, Store } from "./store.js";
import type { Refusal } from "./tool.js";

export interface From {
	readonly page: string;
	readonly entity?: string | undefined;
	readonly tools?: ReadonlyArray<string> | undefined;
}

export type WaitAnswer =
	| "starter"
	| "anyone"
	| "signed-in"
	| `role:${string}`
	| "flow";

// biome-ignore lint/suspicious/noExplicitAny: a wait of any schema
export type WaitPayload = Schema.Codec<any, any, never, never>;

export type InputSchema<I> = Schema.Codec<I, NoInfer<I>, never, never>;

export const ReactionInput = Schema.Struct({
	entityId: Schema.String,
	seq: Schema.Number,
	kind: Schema.String,
});
export type ReactionInput = typeof ReactionInput.Type;

export interface WaitRule {
	readonly answer: WaitAnswer;
	readonly payload?: WaitPayload | undefined;
}

declare const read: unique symbol;
declare const closed: unique symbol;

type Gone = symbol & { readonly [closed]: true };

export type Address = (string & { readonly [read]: true }) | Gone;

const GONE = Symbol("gone") as Gone;

export function ipOf(request: { readonly ip?: string | undefined }): Address {
	return request.ip === undefined ? GONE : (request.ip as Address);
}

const REQUEST_SOURCES = ["trpc", "http", "mcp", "page"] as const;

type Who = {
	readonly user:
		| { readonly id: string; readonly role?: string | null | undefined }
		| undefined;
	readonly flow?: string | undefined;
	readonly outside?: `outside:${string}` | undefined;
	readonly agent?:
		| {
				readonly id: string;
				readonly acts: ActsFor;
				readonly role?: string | null | undefined;
		  }
		| undefined;
};

export type ActsFor = "sender" | "itself";

export type Calling =
	| (Who & {
			readonly source: (typeof REQUEST_SOURCES)[number];
			readonly address: Address;
	  })
	| (Who & {
			readonly source: "agent" | "step" | "command";
			readonly address?: undefined;
	  });

export const isRequest = (
	calling: Calling,
): calling is Extract<Calling, { readonly address: Address }> =>
	(REQUEST_SOURCES as ReadonlyArray<string>).includes(calling.source);

export type Calls = Calling | Effect.Effect<Calling>;

export class CallerRead extends Context.Service<
	CallerRead,
	Effect.Effect<Calling>
>()("@psytogen/flow/Caller") {}

export type Caller = CallerRead;

export const Caller: Effect.Effect<Calling, never, Caller> = Effect.flatMap(
	Effect.service(CallerRead),
	(read) => read,
);

export const provideCaller =
	(caller: Calling) =>
	<A, E, R>(
		effect: Effect.Effect<A, E, R>,
	): Effect.Effect<A, E, Exclude<R, Caller>> =>
		Effect.provideService(effect, CallerRead, Effect.succeed(caller));

export class FlowContext extends Context.Service<
	FlowContext,
	{
		readonly id: FlowId;
		readonly worker: string;
		readonly store: Store;
		readonly journal: { seq: number; readonly facts: Array<JournalFact> };
		readonly cursor: { index: number; at: number };
		readonly replay: boolean;
		readonly interval: number | undefined;
		readonly stepTimeout: Duration.Duration;
		readonly writes: Semaphore.Semaphore;
		readonly from: From | undefined;
		readonly cut: ReadonlyArray<string> | undefined;
		readonly by: PartyId | undefined;
		readonly flow: string;
		readonly version: string;
		readonly waits: Readonly<Record<string, WaitRule>>;
		readonly takes: WaitPayload;
	}
>()("@psytogen/flow/FlowContext") {}

export class Writes extends Context.Service<
	Writes,
	{ readonly stage: (write: Recorded | Staged) => void }
>()("@psytogen/flow/Writes") {}

const callers = new WeakMap<Writes["Service"], Effect.Effect<Calling>>();

const stagedOn = new WeakMap<
	Writes["Service"],
	ReadonlyArray<Recorded | Staged>
>();

export const stagedOf = (
	writes: Writes["Service"],
): ReadonlyArray<Recorded | Staged> => stagedOn.get(writes) ?? [];

export const callerOf = (
	writes: Writes["Service"],
): Effect.Effect<Calling> | undefined => callers.get(writes);

export const unitOfWork = (
	of: string,
	staged: Array<Recorded | Staged>,
	caller?: Effect.Effect<Calling>,
) => {
	let open = true;
	const writes: Writes["Service"] = {
		stage: (write: Recorded | Staged) => {
			if (!open) {
				throw new Error(
					`${of}: ${"statement" in write ? "a statement" : `a write of ${write.facts.map((fact) => fact.type).join(", ")}`} was staged after its run returned, so no commit carries it; next: stage every write before the run returns, never from a fiber or a stream that outlives it`,
				);
			}
			staged.push(write);
		},
	};
	if (caller !== undefined) callers.set(writes, caller);
	stagedOn.set(writes, staged);
	return {
		writes,
		close: Effect.sync(() => {
			open = false;
		}),
	};
};

export type StoreReads = Pick<
	Store,
	| "load"
	| "highest"
	| "highestOfKind"
	| "keyed"
	| "named"
	| "current"
	| "noLaterThan"
	| "clock"
	| "subscribe"
	| "instance"
	| "instances"
	| "rows"
	| "waitingFor"
	| "waitingCount"
>;

export class JournalStore extends Context.Service<JournalStore, StoreReads>()(
	"@psytogen/flow/JournalStore",
) {}

export class Costs extends Context.Service<
	Costs,
	{ readonly spend: (cost: StepCost) => void }
>()("@psytogen/flow/Costs") {}

export interface Billed {
	readonly type: "answer_lost" | "answer_misfit";
	readonly cost: StepCost;
	readonly noted?: true;
}

export interface Bills {
	open: ReadonlyArray<Billed>;
	lost: ReadonlyArray<Billed>;
	closed?: true;
}

export const Bill = Context.Reference<Bills | undefined>(
	"@psytogen/flow/Bill",
	{ defaultValue: () => undefined },
);

export const CallInstant = Context.Reference<Date | undefined>(
	"@psytogen/flow/CallInstant",
	{ defaultValue: () => undefined },
);

export const PricedAt = Context.Reference<((step: string) => Date) | undefined>(
	"@psytogen/flow/PricedAt",
	{ defaultValue: () => undefined },
);

export const calledAt: Effect.Effect<Date> = Effect.flatMap(
	CallInstant,
	(recorded) =>
		recorded === undefined
			? Effect.map(Clock.currentTimeMillis, (at) => new Date(at))
			: Effect.succeed(recorded),
);

export const Files = Context.Reference<FileStore | undefined>(
	"@psytogen/flow/Files",
	{ defaultValue: () => undefined },
);

export class Sends extends Context.Service<
	Sends,
	Effect.Effect<void, Refusal>
>()("@psytogen/flow/Sends") {}

export const logged = <A, E, R>(
	effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
	effect.pipe(
		Effect.tapDefect((defect) =>
			Effect.logError(defect instanceof Error ? defect.message : defect),
		),
	);

export const stage = (write: Recorded): Effect.Effect<void, never, Writes> =>
	logged(
		Effect.gen(function* () {
			const writes = yield* Writes;
			writes.stage(write);
		}),
	);

export const split = (
	staged: ReadonlyArray<Recorded | Staged>,
): {
	readonly record: Array<Recorded>;
	readonly statements: Array<Staged>;
} => ({
	record: staged.filter((each): each is Recorded => !("statement" in each)),
	statements: staged.filter((each): each is Staged => "statement" in each),
});

export type Engine = FlowContext;

export const flowBody = <A, E>(
	body: Effect.Effect<A, E, Engine>,
): Effect.Effect<A, E, Engine> => body;
