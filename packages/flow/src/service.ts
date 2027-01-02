import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PgClient } from "@effect/sql-pg";
import { Cause, Context, Data, Effect, Option, Schema } from "effect";
import { dual } from "effect/Function";
import type { Statement } from "effect/sql";
import { recordCalls } from "./calls.js";
import { unreported } from "./cost.js";
import { describeFailure } from "./describe.js";
import type { ActsFor, Bills, Caller, Calling, Calls, From } from "./door.js";
import {
	Bill,
	CallerRead,
	Costs,
	callerOf,
	FlowContext,
	JournalStore,
	logged,
	Sends,
	split,
	stage,
	unitOfWork,
	Writes,
} from "./door.js";
import type {
	Flow,
	FlowEnded,
	InputRefused,
	KeyReused,
	NoSuchFlow,
	NoSuchWait,
	NotAdmitted,
	PayloadRefused,
	Recorded,
	StepAnswer,
	StepCost,
	Whose,
} from "./flow.js";
import {
	GivenRole,
	knownAs,
	listingOf,
	RoleRead,
	signalStaged,
	startedByItsFacts,
	startOf,
	writesFor,
} from "./flow.js";
import {
	BadFlowId,
	type PartyId,
	shown,
	shownIn,
	startIdProblem,
	unstorableIn,
	userOf,
} from "./id.js";
import type { Rule } from "./rule.js";
import type {
	Fact,
	Staged,
	StagedStatement,
	StatementRefusals,
	Store,
	StoreError,
	Write,
} from "./store.js";
import {
	QUERY_WORDS,
	refusedWord,
	StaleWrite,
	sqlOf,
	statementRefusal,
	storable,
} from "./store.js";
import type { Whole } from "./surface.js";
import type {
	Answered,
	Refusal,
	RefusalKind,
	Tool,
	Unavailable,
} from "./tool.js";
import {
	answered,
	ChoiceMarked,
	costMissing,
	Granted,
	tool,
	unapprovedRefusal,
	unavailable,
} from "./tool.js";

export const spend = (cost: StepCost): Effect.Effect<void, never, Costs> => {
	const missing = costMissing(cost);
	if (missing !== undefined) {
		return Effect.die(
			new Error(
				`spend: its cost has no ${missing}; next: give model, reason and answered as strings and input and output as numbers, as StepCost holds them`,
			),
		);
	}
	return Effect.flatMap(Effect.service(Costs), (costs) =>
		Effect.sync(() => costs.spend(cost)),
	);
};

const plain = ({ reason, next, kind }: Refusal): Refusal =>
	kind === undefined ? { reason, next } : { reason, next, kind };

const toldOf = (input: unknown, refusal: Refusal): Refusal =>
	plain({
		...refusal,
		reason: shownIn(input, refusal.reason),
		next: shownIn(input, refusal.next),
	});

const tellStatements = (
	input: unknown,
	staged: Array<Recorded | Staged>,
): void => {
	for (const [index, write] of staged.entries()) {
		if (!("statement" in write)) continue;
		const { held, none } = write;
		staged[index] = {
			...write,
			...(held === undefined ? {} : { held: toldOf(input, held) }),
			...(none === undefined ? {} : { none: toldOf(input, none) }),
		};
	}
};

export type CallerStatement = (
	id: string,
	role: string,
) => Effect.Effect<void, never, Writes>;

export const stageStatement = (
	statement: StagedStatement,
	refusals: StatementRefusals = {},
	options: { readonly caller?: boolean | undefined } = {},
): Effect.Effect<void, never, Writes> => {
	if (typeof statement !== "function") {
		return Effect.die(
			new Error(
				"stageStatement: its statement is no function; next: stage (sql) => sql`…`, one statement under the tag it is handed",
			),
		);
	}
	const empty = (["held", "none"] as const).find(
		(key) => refusals[key]?.next.trim() === "",
	);
	if (empty !== undefined) {
		return Effect.die(
			new Error(
				`stageStatement: its refusal for ${empty} has no next; next: say what the caller should do instead`,
			),
		);
	}
	const staged: Staged = {
		statement,
		...(refusals.held === undefined ? {} : { held: plain(refusals.held) }),
		...(refusals.none === undefined ? {} : { none: plain(refusals.none) }),
		...(options.caller === true ? { caller: true } : {}),
	};
	return logged(
		Effect.gen(function* () {
			const writes = yield* Writes;
			writes.stage(staged);
		}),
	);
};

export const query = <A>(
	statement: (sql: PgClient.PgClient) => Statement.Statement<A>,
): Effect.Effect<ReadonlyArray<A>, never, JournalStore> =>
	typeof statement !== "function"
		? Effect.die(
				new Error(
					"query: its statement is no function; next: query (sql) => sql`SELECT …`, one statement under the tag it is handed",
				),
			)
		: Effect.gen(function* () {
				const store = yield* JournalStore;
				const sql = sqlOf(store);
				if (sql === undefined) {
					return yield* Effect.die(
						new Error(
							"query: this store has no database, so no table is read and no rows are answered; next: run the read on a store with a database, as the server and an integrated test do, or have a unit test name in the read's place what it answers",
						),
					);
				}
				const built = statement(sql);
				const refused = refusedWord(built.compile()[0], QUERY_WORDS);
				if (refused !== undefined) {
					return yield* Effect.die(
						new Error(
							`query: its statement begins ${refused === "" ? "with no word" : refused}, and a query is one SELECT or WITH; next: stage a write with stageStatement, run at the commit`,
						),
					);
				}
				return yield* Effect.orDie(built);
			});

export const refuse = (
	reason: string,
	next: string,
	kind?: RefusalKind,
): Effect.Effect<never, Refusal> =>
	next.trim() === ""
		? Effect.die(
				new Error(
					`refuse: its refusal "${reason}" has no next; next: say what the caller should do instead`,
				),
			)
		: Effect.fail(
				kind === undefined ? { reason, next } : { reason, next, kind },
			);

export const repository = <
	A extends ReadonlyArray<unknown>,
	O,
	E,
	R extends JournalStore | Writes = never,
>(
	fn: (...args: A) => Effect.Effect<O, E, R>,
): ((...args: A) => Effect.Effect<O, E, R>) => fn;

const Doubles = Context.Reference<ReadonlyMap<unknown, unknown>>(
	"@psytogen/flow/Doubles",
	{ defaultValue: () => new Map() },
);

const gateways = new WeakSet<object>();

type Reaches<R extends string> = R &
	(string extends R ? never : R extends "" ? never : unknown);

type MarkedGateway = {
	<A extends ReadonlyArray<unknown>, O, E, const R extends string>(
		fn: (...args: A) => Effect.Effect<O, E, never>,
		options: { readonly sends: true; readonly reaches: Reaches<R> },
	): (...args: A) => Effect.Effect<O, E | Refusal, Sends>;
	<A extends ReadonlyArray<unknown>, O, E, const R extends string>(
		fn: (...args: A) => Effect.Effect<O, E, never>,
		options: { readonly sends: false; readonly reaches: Reaches<R> },
	): (...args: A) => Effect.Effect<O, E, never>;
};

export const gateway: MarkedGateway = (<
	A extends ReadonlyArray<unknown>,
	O,
	E,
	const R extends string,
>(
	fn: (...args: A) => Effect.Effect<O, E, never>,
	options?: { readonly sends?: unknown; readonly reaches?: Reaches<R> },
): ((...args: A) => Effect.Effect<O, E | Refusal, Sends>) => {
	const stated = options?.sends;
	if (stated !== true && stated !== false) {
		throw new Error(
			`gateway: its sends must be true or false, not ${JSON.stringify(stated) ?? String(stated)}; next: sends: true when its call sends something out of the project, false when it only reads`,
		);
	}
	const reach = (...args: A): Effect.Effect<O, E | Refusal, Sends> => {
		const run = Effect.flatMap(Effect.service(Doubles), (doubles) => {
			const double = doubles.get(reach) as typeof fn | undefined;
			if (double === undefined) return fn(...args);
			const others = new Map(doubles);
			others.delete(reach);
			return Effect.provideService(double(...args), Doubles, others);
		});
		return stated
			? Effect.flatMap(
					Effect.flatMap(Effect.service(Sends), (check) => check),
					() => run,
				)
			: run;
	};
	gateways.add(reach);
	return reach;
}) as MarkedGateway;

export const replaceGateway: {
	<A extends ReadonlyArray<unknown>, O, E>(
		gateway: (...args: A) => Effect.Effect<O, E, Sends>,
		double: (...args: A) => Effect.Effect<O, E, never>,
	): <X, Y, R>(effect: Effect.Effect<X, Y, R>) => Effect.Effect<X, Y, R>;
	<X, Y, R, A extends ReadonlyArray<unknown>, O, E>(
		effect: Effect.Effect<X, Y, R>,
		gateway: (...args: A) => Effect.Effect<O, E, Sends>,
		double: (...args: A) => Effect.Effect<O, E, never>,
	): Effect.Effect<X, Y, R>;
} = dual(
	3,
	<X, Y, R>(
		effect: Effect.Effect<X, Y, R>,
		replaced: object,
		double: unknown,
	): Effect.Effect<X, Y, R> =>
		gateways.has(replaced)
			? Effect.updateService(
					effect,
					Doubles,
					(doubles) => new Map([...doubles, [replaced, double]]),
				)
			: Effect.die(
					new Error(
						"replaceGateway: the function it was given is no gateway; next: replace a function marked gateway(…), as the service imports it",
					),
				),
);

// biome-ignore lint/suspicious/noExplicitAny: a service of any schema
export type ServiceInput = Schema.Codec<any, any, never, never>;

type Shared<S extends ServiceInput> = ReturnType<
	typeof Schema.toStandardJSONSchemaV1<
		ReturnType<typeof Schema.toStandardSchemaV1<S>>
	>
>;

export type ServiceNeeds = Caller | JournalStore | Writes | Costs | Sends;

export interface Service<S extends ServiceInput, O, R extends ServiceNeeds> {
	readonly name: string;
	readonly description: string;
	readonly input: Shared<S>;
	readonly run: (input: S["Type"]) => Effect.Effect<O, Refusal, R>;
}

const reads = new WeakMap<Effect.Effect<Calling>, Effect.Effect<Calling>>();

const oneRead = (calling: Calls): Effect.Effect<Effect.Effect<Calling>> =>
	!Effect.isEffect(calling)
		? Effect.succeed(Effect.succeed(calling))
		: Effect.suspend(() => {
				const kept = reads.get(calling);
				if (kept !== undefined) return Effect.succeed(kept);
				return Effect.map(Effect.cached(calling), (cached) => {
					const first = reads.get(calling) ?? cached;
					reads.set(calling, first);
					return first;
				});
			});

const noted = (
	read: Effect.Effect<Calling>,
	asked: { caller?: Calling },
): Effect.Effect<Calling> =>
	Effect.tap(read, (who) =>
		Effect.sync(() => {
			asked.caller = who;
		}),
	);

const ownWrites = <O, R>(
	name: string,
	run: Effect.Effect<O, Refusal, R>,
): Effect.Effect<O, Refusal, R> =>
	Effect.gen(function* () {
		const outer = Option.getOrUndefined(yield* Effect.serviceOption(Writes));
		if (outer === undefined) return yield* run;
		const mine: Array<Recorded | Staged> = [];
		const unit = unitOfWork(`service ${name}`, mine, callerOf(outer));
		const output = yield* run.pipe(
			Effect.provideService(Writes, unit.writes),
			Effect.ensuring(unit.close),
		);
		yield* handed(outer, mine);
		return output;
	}) as Effect.Effect<O, Refusal, R>;

const handed = (
	unit: Writes["Service"],
	writes: ReadonlyArray<Recorded | Staged>,
): Effect.Effect<void> =>
	logged(
		Effect.sync(() => {
			for (const write of writes) unit.stage(write);
		}),
	);

export const service = <
	S extends ServiceInput,
	O,
	R extends ServiceNeeds = never,
>(definition: {
	readonly name: string;
	readonly description: string;
	readonly input: S;
	readonly run: (input: S["Type"]) => Effect.Effect<O, Refusal, R>;
}): Service<S, O, R> => ({
	name: definition.name,
	description: definition.description,
	input: Schema.toStandardJSONSchemaV1(
		Schema.toStandardSchemaV1(definition.input),
	),
	run: (input) => ownWrites(definition.name, definition.run(input)),
});

export type RoleOf = (
	id: string,
) => Effect.Effect<string | null | undefined, never, JournalStore>;

interface Spent {
	cost?: StepCost;
}

const approved = (
	name: string,
	which: "writes" | "sends",
): Effect.Effect<void, Refusal> =>
	Effect.flatMap(ChoiceMarked, (marked) =>
		marked === false
			? Effect.fail(unapprovedRefusal(name, which))
			: Effect.void,
	);

const unheld = (what: string, value: unknown): Refusal | undefined => {
	const found = unstorableIn(value);
	return found === undefined
		? undefined
		: {
				reason: `${what} holds ${found.held}${found.at === "" ? "" : ` at ${found.at}`}, which the store cannot hold`,
				next: `give it without ${found.held}`,
				kind: "invalid",
			};
};

const provided = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	caller: Effect.Effect<Calling>,
	store: Store,
	staged: Array<Recorded | Staged>,
	spent: Spent,
	unsent: { refusal?: Refusal; reached?: true } = {},
): Effect.Effect<O, Refusal> => {
	const sends = approved(svc.name, "sends").pipe(
		Effect.tapError((refusal) =>
			Effect.sync(() => {
				unsent.refusal = refusal;
			}),
		),
		Effect.tap(() =>
			Effect.sync(() => {
				unsent.reached = true;
			}),
		),
	);
	return Effect.flatMap(Bill, (bill) => {
		const refused = unheld("the input", input);
		if (refused !== undefined) return Effect.fail(refused);
		const unit = unitOfWork(`service ${svc.name}`, staged, caller);
		return (svc.run(input) as Effect.Effect<O, Refusal, ServiceNeeds>).pipe(
			Effect.mapError((refusal) => toldOf(input, refusal)),
			Effect.tap(() => Effect.sync(() => tellStatements(input, staged))),
			Effect.provideService(CallerRead, caller),
			Effect.provideService(JournalStore, store),
			Effect.provideService(Writes, unit.writes),
			Effect.provideService(Costs, {
				spend: (cost) => {
					if (spent.cost !== undefined) {
						throw new Error(
							`service ${svc.name}: its run spent twice, ${spent.cost.model} then ${cost.model}; a step records one cost; next: run each paid call in a step of its own`,
						);
					}
					spent.cost = cost;
					if (bill !== undefined) {
						bill.open = [
							...unreported(bill.open, cost),
							{ type: "answer_lost", cost },
						];
					}
				},
			}),
			Effect.provideService(Sends, sends),
			Effect.ensuring(unit.close),
		);
	});
};

export const stageStart = <I, A, E>(
	definition: Flow<I, A, E>,
	id: string,
	input: I,
	options: {
		readonly by?: PartyId | undefined;
		readonly from?: From | undefined;
		readonly cut?: ReadonlyArray<string> | undefined;
	} = {},
): Effect.Effect<boolean, BadFlowId | InputRefused, JournalStore | Writes> =>
	Effect.gen(function* () {
		if (definition.on !== undefined) {
			return yield* Effect.die(
				new Error(startedByItsFacts(`stageStart ${id}`, definition.name)),
			);
		}
		const reason = startIdProblem(id);
		if (reason !== undefined) {
			return yield* Effect.fail(new BadFlowId({ id, reason }));
		}
		const fact = yield* startOf(`stageStart ${id}`, id, {
			flow: definition.name,
			input,
			takes: definition.input,
			version: definition.version,
			from: options.from,
			by: options.by,
			cut: options.cut,
			listing: listingOf(definition),
		});
		const store = yield* JournalStore;
		if ((yield* Effect.orDie(store.highest(id))) > 0) return false;
		yield* stage({ entityId: id, fence: "new", facts: [fact] });
		return true;
	});

export const stageSignal = (
	definition: Pick<Flow<never, unknown, unknown>, "name" | "waits">,
	flowId: string,
	name: string,
	payload: unknown,
	options: {
		readonly key?: string | undefined;
		readonly admits?: Rule<{ readonly starter: string | undefined }>;
	} = {},
): Effect.Effect<
	Fact | undefined,
	| NoSuchWait
	| PayloadRefused
	| NotAdmitted
	| NoSuchFlow
	| FlowEnded
	| KeyReused,
	JournalStore | Writes
> =>
	Effect.gen(function* () {
		const sent = callerOf(yield* Writes);
		if (sent === undefined) {
			return yield* Effect.die(
				new Error(
					`stageSignal: the signal ${name} to ${flowId} is staged on a unit of work no service's run opened, so nobody sends it; next: stage it in a service a surface, a step or an agent's tool runs`,
				),
			);
		}
		const store = yield* JournalStore;
		const read = yield* signalStaged(
			store,
			definition,
			flowId,
			name,
			payload,
			options,
			yield* sent,
		).pipe(Effect.catchTag("StoreError", (error) => Effect.die(error)));
		if ("recorded" in read) return read.recorded;
		for (const write of read.writes) yield* stage(write);
		return undefined;
	});

const callerStated = (
	store: Store,
	asked: { readonly caller?: Calling },
	staged: ReadonlyArray<Recorded | Staged>,
): Effect.Effect<ReadonlyArray<Recorded | Staged>> => {
	const statement = store.callerStatement;
	const user = asked.caller?.user;
	const role = user?.role;
	if (
		statement === undefined ||
		user === undefined ||
		typeof role !== "string" ||
		role === "" ||
		staged.length === 0 ||
		staged.some((each) => "statement" in each && each.caller === true)
	) {
		return Effect.succeed(staged);
	}
	const held: Array<Recorded | Staged> = [];
	const unit = unitOfWork("callerStatement", held);
	return statement(user.id, role).pipe(
		Effect.provideService(Writes, unit.writes),
		Effect.ensuring(unit.close),
		Effect.map(() => [...held, ...staged]),
	);
};

const receiptOf = (key: string): string => `receipt:${key}`;

export class ResultErased extends Data.TaggedClass("ResultErased")<{
	readonly key: string;
	readonly service: string;
}> {}

export interface CallOptions {
	readonly key: string;
	readonly for: `user:${string}` | "caller";
}

interface Ran {
	readonly service: string;
	readonly input: string;
	readonly by?: PartyId;
	readonly source: Calling["source"];
}

const canonical = (value: unknown): string => {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (typeof value === "object" && value !== null) {
		const entries = Object.entries(value).filter(
			([, each]) => each !== undefined,
		);
		entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		return `{${entries.map(([key, each]) => `${JSON.stringify(key)}:${canonical(each)}`).join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
};

const ranOf = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calling,
): Effect.Effect<Ran> =>
	Effect.map(
		Effect.orDie(
			Effect.mapError(
				Schema.encodeUnknownEffect(Schema.toCodecJson(svc.input))(input),
				(issue) =>
					new Error(
						`runService ${svc.name}: its input does not encode by its schema (${issue.message}); next: give it an input of the service's schema`,
					),
			),
		),
		(json): Ran => {
			const by = knownAs(calling);
			return {
				service: svc.name,
				input: createHash("sha256").update(canonical(json)).digest("hex"),
				...(by === undefined ? {} : { by }),
				source: calling.source,
			};
		},
	);

const fromReceipt = <O>(
	store: Store,
	key: string,
	call: Ran,
): Effect.Effect<
	{ readonly result: O | ResultErased } | undefined,
	Refusal | StoreError
> =>
	Effect.gen(function* () {
		const held = (yield* store.load(receiptOf(key))).find(
			(fact) => fact.kind === "service_ran",
		);
		if (held === undefined) return undefined;
		const { service, input, by, source } = held.payload;
		if (
			call.by === undefined ||
			!isDeepStrictEqual(
				{ service, input, by, source },
				{ by: undefined, ...call },
			)
		) {
			return yield* Effect.fail({
				reason: `the key ${shown(key)} already names a call`,
				next: "give each call a key of its own; one made again is answered only to the caller known to have made it",
			});
		}
		return {
			result:
				held.erased !== undefined
					? new ResultErased({ key, service: call.service })
					: (held.payload.result as O),
		};
	});

const spentWords = ({ model, input, output }: StepCost): string =>
	`${model}, ${input} input and ${output} output tokens`;

const billedTo = <A, E, R>(
	store: Store,
	service: string,
	read: Effect.Effect<Calling>,
	run: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
	Effect.flatMap(Bill, (around) => {
		if (around !== undefined && around.closed !== true) return run;
		const bill: Bills = { open: [], lost: [] };
		return run.pipe(
			Effect.provideService(Bill, bill),
			Effect.onExit(() => {
				bill.closed = true;
				const costs = [...bill.lost, ...bill.open].map(({ cost }) => cost);
				return costs.length === 0
					? Effect.void
					: read.pipe(
							Effect.catchCause(() => Effect.succeed(undefined)),
							Effect.flatMap((caller) =>
								recordCalls(store, { service, caller }, costs),
							),
							Effect.catchCause((cause) =>
								Effect.logError(
									`service ${service}: what it spent is not recorded (${costs.map(spentWords).join("; ")}): ${describeFailure(Cause.squash(cause))}`,
								),
							),
						);
			}),
		);
	});

const commitStaged = (
	of: string,
	store: Store,
	staged: ReadonlyArray<Recorded | Staged>,
	caller: Effect.Effect<Calling> | undefined,
	extra: ReadonlyArray<Write> = [],
): Effect.Effect<void, Refusal | StaleWrite | StoreError> =>
	Effect.gen(function* () {
		const { record, statements } = split(staged);
		const writes = [
			...(yield* writesFor(of, record, undefined, store)),
			...extra,
		];
		yield* store
			.append(writes, {
				...(statements.length === 0 ? {} : { statements }),
				...(caller === undefined ? {} : { caller }),
			})
			.pipe(
				Effect.catchTag(
					"StoreError",
					(error): Effect.Effect<never, Refusal | StoreError> => {
						const refusal = statementRefusal(error);
						return refusal === undefined
							? Effect.fail(error)
							: Effect.fail(refusal);
					},
				),
			);
	});

export function runService<S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calls,
	store: Store,
): Effect.Effect<O, Refusal | StaleWrite | StoreError>;
export function runService<S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calls,
	store: Store,
	options: CallOptions,
): Effect.Effect<O | ResultErased, Refusal | StaleWrite | StoreError>;
export function runService<S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Service<S, O, R>,
	input: S["Type"],
	calling: Calls,
	store: Store,
	options?: CallOptions,
): Effect.Effect<O | ResultErased, Refusal | StaleWrite | StoreError> {
	return Effect.gen(function* () {
		const key = options?.key;
		const refused = key === undefined ? undefined : unheld("the key", key);
		if (refused !== undefined) return yield* Effect.fail(refused);
		const read = yield* oneRead(calling);
		const call =
			key === undefined ? undefined : yield* ranOf(svc, input, yield* read);
		if (key !== undefined && call !== undefined) {
			const kept = yield* fromReceipt<O>(store, key, call);
			if (kept !== undefined) return kept.result;
		}
		const staged: Array<Recorded | Staged> = [];
		const asked: { caller?: Calling } = {};
		const caller = noted(read, asked);
		const sending: { reached?: true } = {};
		const output = yield* billedTo(
			store,
			svc.name,
			read,
			provided(svc, input, caller, store, staged, {}, sending),
		);
		if (staged.length === 0) return output;
		const told = <A, E>(commit: Effect.Effect<A, E | StaleWrite>) =>
			Effect.catchIf(
				commit,
				(error): error is StaleWrite =>
					error instanceof StaleWrite && sending.reached === true,
				(stale) =>
					Effect.fail(
						new StaleWrite({
							entityId: stale.entityId,
							seq: stale.seq,
							step: stale.step,
							sent: true,
						}),
					),
			);
		yield* approved(svc.name, "writes");
		const of = `service ${svc.name}`;
		const committing = yield* callerStated(store, asked, staged);
		if (key === undefined || call === undefined) {
			return yield* Effect.as(
				told(commitStaged(of, store, committing, caller)),
				output,
			);
		}
		const result = storable(output);
		return yield* told(
			commitStaged(of, store, committing, caller, [
				{
					entityId: receiptOf(key),
					facts: [
						{
							type: "service_ran",
							...call,
							...(options?.for === undefined || options.for === "caller"
								? {}
								: { for: options.for }),
							result,
						},
					],
					after: 0,
				},
			]).pipe(
				Effect.as(result),
				Effect.catchIf(
					(error): error is StaleWrite => error instanceof StaleWrite,
					(stale) =>
						Effect.flatMap(
							fromReceipt<O>(store, key, call),
							(kept): Effect.Effect<O | ResultErased, StaleWrite> =>
								kept === undefined
									? Effect.fail(stale)
									: Effect.succeed(kept.result),
						),
				),
			),
		);
	});
}

export const Acting = Context.Reference<
	| {
			readonly agent: string;
			readonly acts: ActsFor;
			readonly roleOf: (
				store: Store,
				id: string,
			) => Effect.Effect<string | null | undefined>;
			readonly sender: PartyId | undefined;
	  }
	| undefined
>("@psytogen/flow/Acting", { defaultValue: () => undefined });

const callerIn = (
	context: FlowContext["Service"],
	source: "step" | "agent",
	roleOf: RoleOf | undefined,
): Effect.Effect<Calling> =>
	Effect.gen(function* () {
		const acting = source === "agent" ? yield* Acting : undefined;
		const granted = source === "agent" ? yield* Granted : undefined;
		if (granted !== undefined) {
			const role =
				granted.given !== undefined
					? granted.given
					: roleOf === undefined
						? undefined
						: yield* roleOf(granted.by).pipe(
								Effect.provideService(JournalStore, context.store),
							);
			if (role !== undefined) granted.read.role = role;
			const agentRole =
				acting?.acts === "itself"
					? yield* acting.roleOf(context.store, acting.agent)
					: undefined;
			return {
				source,
				user:
					role === undefined ? { id: granted.by } : { id: granted.by, role },
				...(acting === undefined
					? {}
					: {
							agent: {
								id: acting.agent,
								acts: acting.acts,
								...(agentRole === undefined ? {} : { role: agentRole }),
							},
						}),
				flow: context.id,
			};
		}
		if (acting?.acts === "itself") {
			const role = yield* acting.roleOf(context.store, acting.agent);
			return {
				source,
				user: undefined,
				agent: { id: acting.agent, acts: acting.acts, role },
				flow: context.id,
			};
		}
		const agent =
			acting === undefined
				? {}
				: { agent: { id: acting.agent, acts: acting.acts } };
		const by = userOf(acting === undefined ? context.by : acting.sender);
		if (by === undefined) {
			return { source, user: undefined, ...agent, flow: context.id };
		}
		const given = by === userOf(context.by) ? yield* GivenRole : undefined;
		const role =
			roleOf === undefined
				? undefined
				: given !== undefined
					? given.role
					: yield* roleOf(by).pipe(
							Effect.provideService(JournalStore, context.store),
						);
		const read = yield* RoleRead;
		if (read !== undefined && role !== undefined) read.role = role;
		return {
			source,
			user: role === undefined ? { id: by } : { id: by, role },
			...agent,
			flow: context.id,
		};
	});

export interface InStepOptions {
	readonly whose: Whose | undefined;
}

export const inStep = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Whole<S, O, R>,
	input: S["Type"],
	roleOf?: RoleOf,
	said?: InStepOptions,
): Effect.Effect<StepAnswer<O>, Refusal, FlowContext | Writes> =>
	Effect.gen(function* () {
		const context = yield* FlowContext;
		const step = yield* Writes;
		const read = Schema.decodeUnknownResult(Schema.toType(svc.input))(input);
		if (read._tag === "Failure") {
			return yield* Effect.fail({
				reason: `${svc.name}: its input does not match its schema (${read.failure.message.replace(/\s+/g, " ")})`,
				next: `give ${svc.name} an input its schema reads: check a value from a signal, a report or a model before the step`,
				kind: "invalid" as const,
			});
		}
		const staged: Array<Recorded | Staged> = [];
		const spent: Spent = {};
		const asked: { caller?: Calling } = {};
		const caller = noted(
			Effect.succeed(yield* callerIn(context, "step", roleOf)),
			asked,
		);
		const result = yield* provided(
			svc,
			input,
			caller,
			context.store,
			staged,
			spent,
		);
		if (staged.length > 0) yield* approved(svc.name, "writes");
		yield* handed(step, yield* callerStated(context.store, asked, staged));
		return {
			result,
			...(spent.cost === undefined ? {} : { cost: spent.cost }),
			...(said?.whose === undefined ? {} : { whose: said.whose }),
		};
	});

export interface AgentToolOptions {
	readonly approval: boolean;
}

export const agentTool = <S extends ServiceInput, O, R extends ServiceNeeds>(
	svc: Whole<S, O, R>,
	...rest: Writes extends R
		? [roleOf: RoleOf | undefined, options: AgentToolOptions]
		: Sends extends R
			? [roleOf: RoleOf | undefined, options: AgentToolOptions]
			: [roleOf?: RoleOf, options?: AgentToolOptions]
): Tool<S["Type"], O | Unavailable | Answered<O | Unavailable>, never> => {
	const roleOf = rest[0];
	const options = rest[1];
	return tool({
		name: svc.name,
		description: svc.description,
		input: svc.input as unknown as Schema.Codec<
			S["Type"],
			unknown,
			never,
			never
		>,
		...(options === undefined ? {} : { approval: options.approval }),
		run: (input) =>
			Effect.gen(function* () {
				const context = Option.getOrUndefined(
					yield* Effect.serviceOption(FlowContext),
				);
				if (context === undefined) {
					return unavailable(
						`${svc.name} runs only in a flow`,
						"call it from a conversation",
					);
				}
				const step = Option.getOrUndefined(yield* Effect.serviceOption(Writes));
				if (step === undefined || (yield* ChoiceMarked) === undefined) {
					return yield* Effect.die(
						new Error(
							`agentTool: ${svc.name} ran in flow ${context.flow} outside a tool's run step, the one step that records its run and answers its refusals; next: offer it to an ask`,
						),
					);
				}
				const staged: Array<Recorded | Staged> = [];
				const spent: Spent = {};
				const unsent: { refusal?: Refusal } = {};
				const asked: { caller?: Calling } = {};
				const caller = noted(
					Effect.succeed(yield* callerIn(context, "agent", roleOf)),
					asked,
				);
				const ran = yield* Effect.result(
					provided(svc, input, caller, context.store, staged, spent, unsent),
				);
				const said = <A>(output: A) =>
					spent.cost === undefined
						? output
						: answered(output, { cost: spent.cost });
				const refused = ({ reason, next }: Refusal) =>
					said(unavailable(reason, next));
				if (unsent.refusal !== undefined) return refused(unsent.refusal);
				if (ran._tag === "Failure") return refused(ran.failure);
				if (staged.length > 0) {
					const marked = yield* Effect.result(approved(svc.name, "writes"));
					if (marked._tag === "Failure") return refused(marked.failure);
				}
				yield* handed(step, yield* callerStated(context.store, asked, staged));
				return said(ran.success);
			}),
	});
};

export const runUnitOfWork = <A, E>(
	effect: Effect.Effect<A, E, JournalStore | Writes>,
	store: Store,
): Effect.Effect<A, E | Refusal | StaleWrite | StoreError> =>
	Effect.gen(function* () {
		const staged: Array<Recorded | Staged> = [];
		const unit = unitOfWork("runUnitOfWork", staged);
		const output = yield* effect.pipe(
			Effect.provideService(JournalStore, store),
			Effect.provideService(Writes, unit.writes),
			Effect.ensuring(unit.close),
		);
		if (staged.length > 0) {
			yield* approved("runUnitOfWork", "writes");
			yield* commitStaged("runUnitOfWork", store, staged, undefined);
		}
		return output;
	});
