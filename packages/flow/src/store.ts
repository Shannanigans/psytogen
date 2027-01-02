import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { PgClient, PgTypes } from "@effect/sql-pg";
import type { Scope } from "effect";
import {
	Data,
	type Duration,
	Effect,
	Option,
	PubSub,
	Queue,
	RcRef,
	Redacted,
	Schema,
	SchemaIssue,
	Stream,
} from "effect";
import { Reactivity } from "effect/reactivity";
import { SqlError, type Statement } from "effect/sql";
import { EVERY, NAMED_PAGE, SWEEP_INTERVAL } from "./constants.js";
import type { Calls } from "./door.js";
import { KIND_TEXTS, type MarkedFlow } from "./engine-text.js";
import { erasedIn } from "./erased.js";
import {
	beginFlows,
	flowPeopleIn,
	flowsByName,
	type KnownRows,
} from "./flow-people.js";
import {
	childOf,
	type FlowId,
	flowOn,
	inboxed,
	inboxOf,
	isFlowId,
	nextSegment,
	requestAt,
	requestName,
	segmentOf,
	storableText,
	unstorable,
} from "./id.js";
import {
	asKept,
	byEntity,
	COLUMNS,
	differing,
	INSTANCE_COLUMNS,
	type Instance,
	type InstanceRead,
	type InstanceRow,
	type InstancesQuery,
	instanceOf,
	planOf,
	type Refolded,
	readOf,
	rowAt,
	settled,
	startedIn,
	startsAFlow,
	type Touched,
	touchedBy,
	type WrongRow,
	wakingOf,
} from "./instances.js";
import {
	type CostsRefolded,
	projectCosts,
	refoldCosts,
} from "./model-costs.js";
import {
	joined,
	type KindMarks,
	keepPeople,
	marksByKind,
	type StreamPeople,
} from "./people.js";
import type { Mark } from "./personal.js";
import type { ReadModelRebuild } from "./read-model.js";
import {
	addressesOf,
	movedRequests,
	projectOpenRequest,
	WAITING_COUNT_MOST,
	WAITING_MOST,
	type WaitingCountQuery,
	type WaitingPerson,
	type WaitingQuery,
	type WaitingRequest,
	waitingOf,
} from "./request.js";
import type { ColumnType, RequiredKey, RequiredTable } from "./schema.js";
import {
	ddl,
	NEWEST_STARTED_FIRST,
	NOT_CLOSED,
	requiredTables,
} from "./schema.js";
import type { CallerStatement } from "./service.js";
import type { Refusal } from "./tool.js";
import { endable, endedWithin } from "./transaction.js";

export interface NewFact {
	readonly type: string;
	readonly [key: string]: unknown;
}

export interface Fact {
	readonly entityId: string;
	readonly seq: number;
	readonly kind: string;
	readonly payload: NewFact;
	readonly recordedAt: Date;
	readonly version: number;
	readonly erased?: Date;
}

export interface Write {
	readonly entityId: string;
	readonly facts: ReadonlyArray<NewFact>;
	readonly after?: number | undefined;
	readonly derive?:
		| ((earlier: ReadonlyArray<Fact>) => { readonly [key: string]: unknown })
		| undefined;
	readonly versions?: { readonly [kind: string]: number } | undefined;
}

export type Projection = (
	written: ReadonlyArray<Fact>,
) => Effect.Effect<void, unknown>;

export type StagedStatement = (
	sql: PgClient.PgClient,
) => Statement.Statement<unknown>;

export interface StatementRefusals {
	readonly held?: Refusal | undefined;
	readonly none?: Refusal | undefined;
}

export interface Staged extends StatementRefusals {
	readonly statement: StagedStatement;
	readonly caller?: true | undefined;
}

const STAGED_WORDS: ReadonlyArray<string> = [
	"INSERT",
	"UPDATE",
	"DELETE",
	"MERGE",
	"WITH",
	"SELECT",
];

export const QUERY_WORDS: ReadonlyArray<string> = ["SELECT", "WITH"];

const firstWordAt = (text: string): number => {
	let at = 0;
	while (at < text.length) {
		if (/\s/.test(text.charAt(at))) {
			at += 1;
		} else if (text.startsWith("--", at)) {
			while (at < text.length && !"\n\r".includes(text.charAt(at))) at += 1;
		} else if (text.startsWith("/*", at)) {
			let depth = 0;
			do {
				if (text.startsWith("/*", at)) {
					depth += 1;
					at += 2;
				} else if (text.startsWith("*/", at)) {
					depth -= 1;
					at += 2;
				} else {
					at += 1;
				}
			} while (depth > 0 && at < text.length);
		} else {
			return at;
		}
	}
	return at;
};

export const refusedWord = (
	text: string,
	words: ReadonlyArray<string> = STAGED_WORDS,
): string | undefined => {
	const word = (
		/^[A-Za-z]*/.exec(text.slice(firstWordAt(text)))?.[0] ?? ""
	).toUpperCase();
	return words.includes(word) ? undefined : word;
};

export interface AppendOptions {
	readonly inline?: ReadonlyArray<Projection> | undefined;
	readonly statements?: ReadonlyArray<Staged> | undefined;
	readonly caller?: Calls | undefined;
	readonly within?: Duration.Duration | undefined;
}

export class StaleWrite extends Data.TaggedError("StaleWrite")<{
	readonly entityId: string;
	readonly seq: number;
	readonly step?: string | undefined;
	readonly sent?: true | undefined;
}> {}

export class StoreError extends Data.TaggedError("StoreError")<{
	readonly cause: unknown;
}> {}

export class StatementRefused extends Data.TaggedError("StatementRefused")<{
	readonly refusal: Refusal;
}> {}

export const looseFence = (writes: ReadonlyArray<Write>): Error | undefined => {
	const loose = writes.find((write) => {
		if (write.facts.length > 0 || write.after === undefined) return false;
		const { ids, threads } = touchedBy([write]);
		return ids.length + threads.length === 0;
	});
	return loose === undefined
		? undefined
		: new Error(
				`append: a write of no facts fences ${loose.entityId}, which no instance's lock holds; next: fence an id a flow may be at or its inbox, or write a fact`,
			);
};

export const statementRefusal = (error: unknown): Refusal | undefined =>
	error instanceof StoreError && error.cause instanceof StatementRefused
		? error.cause.refusal
		: undefined;

const ESCAPED = /\\u(?:0000|d[89a-f])/;

const cleared = (value: unknown): unknown => {
	if (typeof value === "string") return storableText(value);
	if (Array.isArray(value)) return value.map(cleared);
	if (typeof value === "object" && value !== null) {
		return Object.fromEntries(
			Object.entries(value).map(([key, each]) => [
				storableText(key),
				cleared(each),
			]),
		);
	}
	return value;
};

export const storableJson = (value: unknown): string | undefined => {
	const text = JSON.stringify(value);
	if (text === undefined || !ESCAPED.test(text)) return text;
	return JSON.stringify(cleared(JSON.parse(text)));
};

export const storable = <A>(value: A): A => {
	const text = storableJson(value);
	return (text === undefined ? undefined : JSON.parse(text)) as A;
};

export interface MissingPiece {
	readonly table: string;
	readonly column?: string;
	readonly primaryKey?: true;
	readonly unique?: string;
	readonly index?: string;
	readonly expected?: string;
	readonly found?: string;
}

export const pieceLine = (piece: MissingPiece): string => {
	const where =
		piece.column !== undefined
			? `.${piece.column}`
			: piece.primaryKey === true
				? " primary key"
				: piece.unique !== undefined
					? ` unique ${piece.unique}`
					: piece.index !== undefined
						? ` index ${piece.index}`
						: "";
	const expected = piece.expected === undefined ? "" : ` ${piece.expected}`;
	return `${piece.table}${where}:${expected} expected, ${piece.found ?? "none"} found`;
};

export class SchemaMismatch extends Data.TaggedError("SchemaMismatch")<{
	readonly missing: ReadonlyArray<MissingPiece>;
}> {
	override get message(): string {
		return this.missing.map(pieceLine).join("\n");
	}
}

export interface FoundTable {
	readonly columns: ReadonlyArray<{
		readonly name: string;
		readonly type: string;
		readonly nullable: boolean;
	}>;
	readonly indexes: ReadonlyArray<{
		readonly name: string;
		readonly columns: ReadonlyArray<string>;
		readonly unique: boolean;
		readonly primary: boolean;
		readonly where: string | null;
	}>;
}

const DATA_TYPE: { readonly [type in ColumnType]: string } = {
	text: "text",
	integer: "integer",
	bigint: "bigint",
	jsonb: "jsonb",
	timestamptz: "timestamp with time zone",
	boolean: "boolean",
	numeric: "numeric",
};

const keyText = (columns: ReadonlyArray<string>): string =>
	`(${columns.join(", ")})`;

const indexText = (held: FoundTable["indexes"][number]): string =>
	`${keyText(held.columns)}${held.unique ? " unique" : ""}${held.where === null ? "" : ` where ${held.where}`}`;

export const missingPieces = (
	table: RequiredTable,
	found: FoundTable | undefined,
): ReadonlyArray<MissingPiece> => {
	if (found === undefined)
		return [{ table: table.name, expected: "the table" }];
	const missing: Array<MissingPiece> = [];
	const nullability = (nullable: boolean) =>
		nullable ? "nullable" : "NOT NULL";
	for (const column of table.columns) {
		const expected = DATA_TYPE[column.type];
		const held = found.columns.find((each) => each.name === column.name);
		if (held === undefined) {
			missing.push({ table: table.name, column: column.name, expected });
		} else if (held.type !== expected) {
			missing.push({
				table: table.name,
				column: column.name,
				expected,
				found: held.type,
			});
		} else if (held.nullable !== column.nullable) {
			missing.push({
				table: table.name,
				column: column.name,
				expected: nullability(column.nullable),
				found: nullability(held.nullable),
			});
		}
	}
	const primary = found.indexes.find((held) => held.primary);
	if (
		primary === undefined ||
		keyText(primary.columns) !== keyText(table.primaryKey)
	) {
		missing.push({
			table: table.name,
			primaryKey: true,
			expected: keyText(table.primaryKey),
			...(primary === undefined ? {} : { found: keyText(primary.columns) }),
		});
	}
	const keys = (required: ReadonlyArray<RequiredKey>, unique: boolean) => {
		const serves = (held: FoundTable["indexes"][number], key: RequiredKey) =>
			keyText(held.columns) === keyText(key.columns) &&
			(held.unique || !unique) &&
			held.where === (key.where ?? null);
		for (const key of required) {
			const named = found.indexes.find((held) => held.name === key.name);
			if (named !== undefined && serves(named, key)) continue;
			const like =
				named === undefined
					? found.indexes.find((held) => serves(held, key))
					: undefined;
			missing.push({
				table: table.name,
				...(unique ? { unique: key.name } : { index: key.name }),
				expected: `${keyText(key.columns)}${unique ? " unique" : ""}${key.where === undefined ? "" : ` where ${key.where}`}`,
				...(named !== undefined
					? { found: indexText(named) }
					: like !== undefined
						? { found: `${like.name} ${indexText(like)}` }
						: {}),
			});
		}
	};
	keys(table.unique, true);
	keys(table.indexes, false);
	return missing;
};

export interface Forked {
	readonly id: string;
	readonly entities: ReadonlyArray<string>;
}

export interface SubscribeOptions {
	readonly from: number;
}

export interface Store {
	readonly setup: Effect.Effect<void, StoreError>;
	readonly verify: (
		tables: ReadonlyArray<RequiredTable>,
	) => Effect.Effect<void, SchemaMismatch | StoreError>;
	readonly append: (
		writes: ReadonlyArray<Write>,
		options?: AppendOptions,
	) => Effect.Effect<ReadonlyArray<Fact>, StaleWrite | StoreError>;
	readonly load: (
		entityId: string,
		range?: {
			readonly after?: number | undefined;
			readonly upTo?: number | undefined;
		},
	) => Effect.Effect<ReadonlyArray<Fact>, StoreError>;
	readonly highest: (entityId: string) => Effect.Effect<number, StoreError>;
	/** No argument of `highest`: a store wrapping another could drop it, answer wrongly and still compile. */
	readonly highestOfKind: (
		entityId: string,
		kind: string,
	) => Effect.Effect<number, StoreError>;
	readonly keyed: (
		entityId: string,
		key: string,
	) => Effect.Effect<Fact | undefined, StoreError>;
	readonly named: (
		entityId: string,
		reads: ReadonlyArray<readonly [string, number]>,
		limit: number,
	) => Effect.Effect<ReadonlyArray<Fact>, StoreError>;
	readonly current: (
		first: string,
	) => Effect.Effect<string | undefined, StoreError>;
	readonly fork: (
		entityId: string,
		upTo: number,
		tag: string,
	) => Effect.Effect<Forked, StaleWrite | StoreError>;
	readonly noLaterThan: (
		entityId: string,
		point: { readonly entityId: string; readonly seq: number },
	) => Effect.Effect<ReadonlyArray<number>, StoreError>;
	readonly clock: Effect.Effect<number, StoreError>;
	readonly subscribe: (
		entityId: string,
		options: SubscribeOptions,
	) => Stream.Stream<Fact, StoreError>;
	readonly instance: (
		id: string,
	) => Effect.Effect<Instance | undefined, StoreError>;
	readonly rows: (
		ids: ReadonlyArray<string>,
	) => Effect.Effect<ReadonlyArray<InstanceRead>, StoreError>;
	readonly instances: (
		query: InstancesQuery,
	) => Effect.Effect<ReadonlyArray<Instance>, StoreError>;
	readonly waitingFor: (
		query: WaitingQuery,
	) => Effect.Effect<ReadonlyArray<WaitingRequest>, StoreError>;
	readonly waitingCount: (
		query: WaitingCountQuery,
	) => Effect.Effect<Counted, StoreError>;
	readonly rebuildOpenRequests: Effect.Effect<number, StoreError>;
	readonly callerStatement?: CallerStatement | undefined;
}

export interface PostgresStore extends Store {
	readonly sql: PgClient.PgClient;
	readonly maxConnections: number;
	readonly refoldRows: (options: {
		readonly apply: boolean;
		readonly page?: number | undefined;
	}) => Effect.Effect<Refolded, StoreError>;
	readonly refoldCosts: (options: {
		readonly apply: boolean;
	}) => Effect.Effect<CostsRefolded, StoreError>;
	readonly wakes?:
		| Effect.Effect<Stream.Stream<Wake>, never, Scope.Scope>
		| undefined;
	readonly modules?: StoreModules | undefined;
}

export interface StoreModules {
	readonly facts: ReadonlyArray<MarkedFacts>;
	readonly rebuilds: ReadonlyArray<ReadModelRebuild>;
	readonly flows: ReadonlyArray<MarkedFlow>;
}

export const modulesOf = (store: object): StoreModules | undefined =>
	"modules" in store ? (store.modules as StoreModules | undefined) : undefined;

export const sqlOf = (store: object): PgClient.PgClient | undefined =>
	"sql" in store && store.sql != null
		? (store.sql as PgClient.PgClient)
		: undefined;

export const POOL_SIZE = 10;

export const SCHEMA_LOCK = [0x6f726269, 1] as const;

/** Not the row's own lock: a start and a write on its inbox may commit at once before the row stands. */
export const INSTANCES_LOCK = 0x726f7773;

const appended = new WeakSet<object>();

const APPENDED =
	"append: this transaction has appended already, and one that appends twice can deadlock with another writer of the same streams; next: give all its facts to one append, a write for each entity";

/** One for the store, a digest of the entity in its payload: Postgres bounds both, and an id is free text. */
export const CHANNEL = "psytogen_facts";

export const digestOf = (entityId: string): string =>
	createHash("md5").update(entityId, "utf8").digest("hex");

const REFOLD_PAGE = 100;

const OPEN_REQUESTS_BATCH = 1_000;

export interface FactRow {
	readonly entity_id: string;
	readonly seq: number;
	readonly kind: string;
	readonly payload: NewFact;
	readonly recorded_at: Date;
	readonly version: number;
	readonly erased_at?: Date | null;
}

export const headOf = (journal: ReadonlyArray<Fact>): number =>
	journal.reduce((top, fact) => Math.max(top, fact.seq), 0);

export const toFact = (row: FactRow): Fact => ({
	entityId: row.entity_id,
	seq: row.seq,
	kind: row.kind,
	payload: row.payload,
	recordedAt: row.recorded_at,
	version: row.version,
	...(row.erased_at == null ? {} : { erased: row.erased_at }),
});

export const stepEntities = (
	facts: ReadonlyArray<Pick<Fact, "kind" | "payload">>,
): Array<string> => {
	const named: Array<string> = [];
	for (const fact of facts) {
		if (fact.kind !== "step_completed") continue;
		const entities = fact.payload.entities;
		if (!Array.isArray(entities)) continue;
		for (const entity of entities) {
			if (typeof entity === "string" && !named.includes(entity)) {
				named.push(entity);
			}
		}
	}
	return named;
};

export const stepReads = (
	facts: ReadonlyArray<Pick<Fact, "kind" | "payload">>,
): Array<string> => {
	const named: Array<string> = [];
	for (const fact of facts) {
		if (fact.kind !== "step_completed") continue;
		const reads = fact.payload.reads;
		if (!Array.isArray(reads)) continue;
		for (const entity of reads) {
			if (typeof entity === "string" && !named.includes(entity)) {
				named.push(entity);
			}
		}
	}
	return named;
};

export const ceilings = (
	journal: ReadonlyArray<{
		readonly seq: number;
		readonly kind: string;
		readonly payload: { readonly [key: string]: unknown };
	}>,
	upTo: number,
): Map<string, number> => {
	const cut = new Map<string, number>();
	for (const fact of journal) {
		if (fact.kind !== "step_completed" || fact.seq <= upTo) continue;
		const from = fact.payload.from;
		if (typeof from !== "object" || from === null) continue;
		for (const [entity, seq] of Object.entries(from)) {
			if (typeof seq !== "number") continue;
			cut.set(entity, Math.min(cut.get(entity) ?? seq - 1, seq - 1));
		}
	}
	return cut;
};

export const forkMap = (
	entityId: string,
	head: ReadonlyArray<Fact>,
	tag: string,
): ReadonlyArray<readonly [string, string]> => {
	const forked = childOf(entityId, tag);
	return [
		[entityId, forked],
		...(startsAFlow(head) ? stepEntities(head) : [])
			.filter((entity) => entity !== entityId)
			.map((entity) => {
				const name = requestName(entity, entityId);
				return [
					entity,
					name === undefined ? childOf(entity, tag) : requestAt(forked, name),
				] as const;
			}),
	];
};

export const versionOf = (write: Write, kind: string): number =>
	write.versions?.[kind] ?? 1;

export const badVersion = (writes: ReadonlyArray<Write>): Error | undefined => {
	for (const write of writes) {
		const versions = write.versions;
		if (versions === undefined) continue;
		for (const [kind, version] of Object.entries(versions)) {
			if (!Number.isInteger(version) || version < 1) {
				return new Error(
					`append: the write to ${write.entityId} gives ${kind} the version ${String(version)}; next: give a whole number of at least 1`,
				);
			}
		}
		const unnamed = write.facts.find(
			(fact) => !Object.hasOwn(versions, fact.type),
		);
		if (unnamed !== undefined) {
			return new Error(
				`append: the write to ${write.entityId} records ${unnamed.type} with no version in versions; next: name every kind the write records in versions (a kind of another module: that module's versions)`,
			);
		}
	}
	return undefined;
};

const unstorableKey = (writes: ReadonlyArray<Write>): Error | undefined => {
	for (const write of writes) {
		const id = JSON.stringify(write.entityId);
		const held = unstorable(write.entityId);
		if (held !== undefined) {
			return new Error(
				`append: the entity id ${id} holds ${held}, which the store cannot hold; next: give an id without it`,
			);
		}
		for (const fact of write.facts) {
			const kind = unstorable(fact.type);
			if (kind !== undefined) {
				return new Error(
					`append: the write to ${id} records the kind ${JSON.stringify(fact.type)}, which holds ${kind} the store cannot hold; next: name the kind without it`,
				);
			}
		}
	}
	return undefined;
};

const unforkable = (entityId: string, tag: string): Error | undefined => {
	const held = unstorable(entityId);
	if (held !== undefined) {
		return new Error(
			`fork: the entity id ${JSON.stringify(entityId)} holds ${held}, which the store cannot hold; next: give an id without it`,
		);
	}
	const tagged = unstorable(tag);
	return tagged === undefined
		? undefined
		: new Error(
				`fork: the tag ${JSON.stringify(tag)} holds ${tagged}, which the store cannot hold; next: give a tag without it`,
			);
};

const holdable = (...texts: ReadonlyArray<string>): boolean =>
	texts.every((text) => unstorable(text) === undefined);

export const guarded = <S extends Store>(store: S): S => ({
	...store,
	append: (writes, options) =>
		Effect.suspend(() => {
			const refused = unstorableKey(writes);
			return refused === undefined
				? store.append(writes, options)
				: Effect.die(refused);
		}),
	load: (entityId, range) =>
		holdable(entityId) ? store.load(entityId, range) : Effect.succeed([]),
	highest: (entityId) =>
		holdable(entityId) ? store.highest(entityId) : Effect.succeed(0),
	highestOfKind: (entityId, kind) =>
		holdable(entityId, kind)
			? store.highestOfKind(entityId, kind)
			: Effect.succeed(0),
	keyed: (entityId, key) =>
		holdable(entityId, key)
			? store.keyed(entityId, key)
			: Effect.succeed(undefined),
	named: (entityId, reads, limit) =>
		holdable(entityId, ...reads.map(([name]) => name))
			? store.named(entityId, reads, limit)
			: Effect.succeed([]),
	current: (first) =>
		holdable(first) ? store.current(first) : Effect.succeed(undefined),
	fork: (entityId, upTo, tag) =>
		Effect.suspend(() => {
			const refused = unforkable(entityId, tag);
			return refused === undefined
				? store.fork(entityId, upTo, tag)
				: Effect.die(refused);
		}),
	noLaterThan: (entityId, point) =>
		holdable(entityId, point.entityId)
			? store.noLaterThan(entityId, point)
			: Effect.succeed([]),
	subscribe: (entityId, options) =>
		holdable(entityId) ? store.subscribe(entityId, options) : Stream.never,
	instance: (id) =>
		holdable(id) ? store.instance(id) : Effect.succeed(undefined),
	rows: (ids) => store.rows(ids.filter((id) => holdable(id))),
	instances: (query) =>
		Effect.suspend(() => {
			const refused = limitProblem("instances", query.limit);
			return refused !== undefined
				? Effect.die(refused)
				: holdable(query.flow, query.by, query.before ?? "")
					? store.instances(query)
					: Effect.succeed([]);
		}),
	waitingFor: (query) =>
		Effect.suspend(() => {
			const refused = waitingProblem("waitingFor", query, WAITING_MOST);
			return refused !== undefined
				? Effect.die(refused)
				: holdable(...addressesOf(query.person), query.before?.request ?? "")
					? store.waitingFor(query)
					: Effect.succeed([]);
		}),
	waitingCount: (query) =>
		Effect.suspend(() => {
			const refused = waitingProblem("waitingCount", query, WAITING_COUNT_MOST);
			return refused !== undefined
				? Effect.die(refused)
				: holdable(...addressesOf(query.person))
					? store.waitingCount(query)
					: Effect.succeed(countedTo(0, query.limit));
		}),
});

export const limitProblem = (read: string, limit: number): Error | undefined =>
	Number.isSafeInteger(limit) && limit >= 1
		? undefined
		: new Error(
				`${read}: the limit ${String(limit)} is no whole number of at least 1; next: give one`,
			);

export const waitingProblem = (
	read: string,
	query: { readonly person: WaitingPerson; readonly limit: number },
	most: number,
): Error | undefined =>
	typeof query.person?.id !== "string" || query.person.id === ""
		? new Error(
				`${read}: the person has no id; next: give the id their session carries`,
			)
		: (limitProblem(read, query.limit) ??
			(query.limit > most
				? new Error(
						`${read}: the limit ${String(query.limit)} is over ${most}, the most it reads; next: give at most ${most}`,
					)
				: undefined));

export interface Counted {
	readonly count: number;
	readonly more: boolean;
}

export const countedTo = (count: number, limit: number): Counted => ({
	count: Math.min(count, limit),
	more: count > limit,
});

const failure = (cause: SqlError.SqlError) => new StoreError({ cause });

const isDeadlock = (error: unknown): boolean => {
	if (!(error instanceof StoreError)) return false;
	const { cause } = error;
	return SqlError.isSqlError(cause) && cause.reason._tag === "DeadlockError";
};

const DEADLOCKED: Refusal = {
	reason: "another write took the same rows at the same moment",
	next: "call it again",
	kind: "conflict",
};

const TOO_LONG: Refusal = {
	reason: "a value given is longer than the store holds",
	next: "give a shorter one",
	kind: "invalid",
};

const lengthRefused = (cause: unknown): unknown => {
	const inner = SqlError.isSqlError(cause) ? cause.reason.cause : undefined;
	const code =
		typeof inner === "object" && inner !== null && "code" in inner
			? inner.code
			: undefined;
	return code === "22001" || code === "54000"
		? new StatementRefused({ refusal: TOO_LONG })
		: cause;
};

const storableParameter = (value: unknown): unknown => {
	if (typeof value === "string") return storableText(value);
	if (Array.isArray(value)) return value.map(storableParameter);
	if (!PgTypes.isParameter(value)) return value;
	return {
		...value,
		value:
			value.oid === PgTypes.OID.json || value.oid === PgTypes.OID.jsonb
				? storable(value.value)
				: storableParameter(value.value),
	};
};

const rowCountOf = (raw: unknown): number | undefined =>
	typeof raw === "object" &&
	raw !== null &&
	"rowCount" in raw &&
	typeof raw.rowCount === "number"
		? raw.rowCount
		: undefined;

class UnfencedRace {
	readonly _tag = "UnfencedRace";
}

export const LISTENING = "listening";

export type Wake =
	| { readonly digest: string; readonly seq: number }
	| typeof LISTENING;

/** The query keys `@effect/sql-pg` 4.0.5's `parseUrl` reads; it ignores any other. */
const DRIVER_KEYS = new Set([
	"host",
	"port",
	"user",
	"password",
	"dbname",
	"application_name",
	"options",
	"connect_timeout",
	"sslmode",
]);

/** Names nothing of the string: Node's parse error holds it, its password too. */
export const connectionStringProblem = (
	connectionString: string | Redacted.Redacted<string>,
): string | undefined => {
	const value = Redacted.isRedacted(connectionString)
		? Redacted.value(connectionString)
		: connectionString;
	const parsed = URL.parse(value);
	if (parsed === null) return "the connection string is not a URL";
	if (`${parsed.pathname}${parsed.search}${parsed.hash}`.includes("@")) {
		return "the connection string holds an @ after its host; give the password before the host, as postgres://<user>:<password>@<host>/<database>, percent-escaped";
	}
	if (parsed.searchParams.has("password")) {
		return "the connection string holds a password in its query; give it before the host, as postgres://<user>:<password>@<host>/<database>, percent-escaped";
	}
	if ([...parsed.searchParams.keys()].some((key) => !DRIVER_KEYS.has(key))) {
		return "the connection string holds a key in its query the store does not read; keep only host, port, user, dbname, options, application_name, connect_timeout and sslmode there";
	}
	return undefined;
};

export const instancesOn = (
	sql: PgClient.PgClient,
	{ flow, by, before, limit }: InstancesQuery,
): Effect.Effect<ReadonlyArray<Instance>, StoreError> =>
	(before === undefined
		? sql<Omit<InstanceRow, "fold">>`SELECT ${sql.literal(INSTANCE_COLUMNS)}
			FROM instances WHERE by = ${by}::text AND flow = ${flow}::text
			AND starts_with(thread, ${flowOn(flow, "")}::text)
			AND parent IS NULL AND ${sql.literal(NOT_CLOSED)}
			ORDER BY ${sql.literal(NEWEST_STARTED_FIRST)} LIMIT ${limit}::int8`
		: sql<
				Omit<InstanceRow, "fold">
			>`WITH last AS (SELECT started_at FROM instances
				WHERE id = ${before}::text AND by = ${by}::text AND flow = ${flow}::text
				AND starts_with(thread, ${flowOn(flow, "")}::text))
			SELECT ${sql.literal(INSTANCE_COLUMNS)} FROM instances
			WHERE by = ${by}::text AND flow = ${flow}::text
			AND starts_with(thread, ${flowOn(flow, "")}::text)
			AND parent IS NULL AND ${sql.literal(NOT_CLOSED)}
			AND started_at <= (SELECT started_at FROM last)
			AND (started_at < (SELECT started_at FROM last)
				OR id COLLATE "C" < ${before}::text COLLATE "C")
			ORDER BY ${sql.literal(NEWEST_STARTED_FIRST)} LIMIT ${limit}::int8`
	).pipe(
		Effect.map((rows) => rows.map(instanceOf)),
		Effect.mapError(failure),
	);

const openedBy = (
	sql: PgClient.PgClient,
	person: WaitingPerson,
	before: WaitingQuery["before"],
	limit: number,
) =>
	sql.join(
		" UNION ALL ",
		false,
	)(
		addressesOf(person).map(
			(address) =>
				sql`(SELECT opened FROM open_requests WHERE address = ${address}::text AND ${
					before === undefined
						? sql.literal("true")
						: sql`opened < (SELECT id FROM facts WHERE entity_id = ${before.request}::text AND seq = 1 AND kind = 'request_opened'::text
							AND jsonb_typeof(payload #> '{opened,may}'::text[]) = 'array'
							AND (payload #> '{opened,may}'::text[]) ?| ${[...addressesOf(person)]}::text[])`
				} ORDER BY opened DESC LIMIT ${limit}::int8)`,
		),
	);

export interface RequestRead {
	readonly request: string;
	readonly opened: string;
	readonly facts: ReadonlyArray<Fact>;
}

export const requestsOpened = (
	sql: PgClient.PgClient,
	from: Statement.Fragment,
	limit: number,
): Effect.Effect<ReadonlyArray<RequestRead>, StoreError> =>
	sql<
		FactRow & { readonly opened: string }
	>`WITH page AS (SELECT DISTINCT opened FROM ${from}
			ORDER BY opened DESC LIMIT ${limit}::int8)
		SELECT page.opened::text AS opened, f.entity_id, f.seq, f.kind, f.payload, f.recorded_at, f.version, f.erased_at
		FROM page JOIN facts AS o ON o.id = page.opened
		JOIN facts AS f ON f.entity_id = o.entity_id
		ORDER BY page.opened DESC, f.seq`.pipe(
		Effect.map((rows) =>
			[...Map.groupBy(rows, (row) => row.opened)].map(([opened, own]) => ({
				request: String(own[0]?.entity_id),
				opened,
				facts: visible(own.map(toFact)),
			})),
		),
		Effect.mapError(failure),
	);

export const waitingOn = (
	sql: PgClient.PgClient,
	{ person, before, limit }: WaitingQuery,
): Effect.Effect<ReadonlyArray<WaitingRequest>, StoreError> =>
	requestsOpened(
		sql,
		sql`(${openedBy(sql, person, before, limit)}) AS each`,
		limit,
	).pipe(
		Effect.map((requests) =>
			requests.flatMap(({ request, facts }) => {
				const waiting = waitingOf(request, facts, person);
				return waiting === undefined ? [] : [waiting];
			}),
		),
	);

export const waitingCountOn = (
	sql: PgClient.PgClient,
	{ person, limit }: WaitingCountQuery,
): Effect.Effect<Counted, StoreError> =>
	waitingOn(sql, { person, limit: limit + 1 }).pipe(
		Effect.map((listed) => countedTo(listed.length, limit)),
	);

export const postgresStore = (
	connectionString: string | Redacted.Redacted<string>,
	options?: {
		readonly maxConnections?: number | undefined;
		readonly callerStatement?: CallerStatement | undefined;
		readonly facts?: ReadonlyArray<MarkedFacts> | undefined;
		readonly rebuilds?: ReadonlyArray<ReadModelRebuild> | undefined;
		readonly flows?: ReadonlyArray<MarkedFlow> | undefined;
	},
): Effect.Effect<PostgresStore, StoreError, Scope.Scope> =>
	Effect.gen(function* () {
		const marked = yield* Effect.try({
			try: () => markedKinds(options?.facts ?? []),
			catch: (cause) => new StoreError({ cause }),
		});
		const url = Redacted.isRedacted(connectionString)
			? connectionString
			: Redacted.make(connectionString);
		const problem = connectionStringProblem(url);
		if (problem !== undefined) {
			return yield* Effect.fail(new StoreError({ cause: new Error(problem) }));
		}
		const sql = yield* PgClient.make({
			url,
			maxConnections: options?.maxConnections ?? POOL_SIZE,
		}).pipe(Effect.provide(Reactivity.layer), Effect.mapError(failure));
		Object.assign(sql, { withTransaction: endable(sql) });

		/**
		 * `listen` fails its queue when its connection dies, with no reconnect (`@effect/sql-pg` 4.0.5). Only a
		 * `LISTEN` that itself fails waits before the next: a wait after every failure would delay each recovery.
		 */
		const wakes = yield* PubSub.unbounded<Wake>();
		const listen = Effect.forever(
			Effect.gen(function* () {
				let listened = false;
				yield* Effect.scoped(
					Effect.gen(function* () {
						const notes = yield* sql
							.listen(CHANNEL)
							.pipe(Effect.mapError(failure));
						listened = true;
						yield* PubSub.publish(wakes, LISTENING);
						for (;;) {
							const note = yield* Queue.take(notes).pipe(
								Effect.mapError(failure),
							);
							const [digest = "", seq] = note.payload.split(":");
							yield* PubSub.publish(wakes, { digest, seq: Number(seq) });
						}
					}),
				).pipe(Effect.ignore);
				if (!listened) yield* Effect.sleep(SWEEP_INTERVAL);
			}),
		);
		const listener = yield* RcRef.make({ acquire: Effect.forkScoped(listen) });

		const setup = sql
			.withTransaction(
				Effect.gen(function* () {
					yield* sql`SELECT pg_advisory_xact_lock(${SCHEMA_LOCK[0]}::int4, ${SCHEMA_LOCK[1]}::int4)`;
					for (const table of Object.values(requiredTables)) {
						for (const statement of ddl(table)) yield* sql.unsafe(statement);
					}
				}),
			)
			.pipe(Effect.asVoid, Effect.mapError(failure));

		const found = (name: string) =>
			Effect.gen(function* () {
				const columns = yield* sql<{
					readonly column_name: string;
					readonly data_type: string;
					readonly is_nullable: string;
				}>`SELECT column_name, data_type, is_nullable
					FROM information_schema.columns
					WHERE table_schema = current_schema() AND table_name = ${name}::text`;
				if (columns.length === 0) return undefined;
				const indexes = yield* sql<{
					readonly name: string;
					readonly columns: ReadonlyArray<string>;
					readonly unique: boolean;
					readonly primary: boolean;
					readonly where: string | null;
				}>`SELECT i.relname AS name, x.indisunique AS unique, x.indisprimary AS primary,
						pg_get_expr(x.indpred, x.indrelid, true) AS where,
						ARRAY(
							SELECT CASE WHEN k.attnum = 0
								THEN pg_get_indexdef(x.indexrelid, k.ord::int4, true)
								ELSE a.attname::text || CASE WHEN c.oid IS NULL OR c.oid = a.attcollation
									THEN '' ELSE ' COLLATE ' || quote_ident(c.collname) END END
							FROM unnest(x.indkey::int2[], x.indcollation::oid[]) WITH ORDINALITY AS k(attnum, coll, ord)
							LEFT JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum
							LEFT JOIN pg_collation c ON c.oid = k.coll
							WHERE k.ord <= x.indnkeyatts
							ORDER BY k.ord
						) AS columns
					FROM pg_index x
					JOIN pg_class t ON t.oid = x.indrelid
					JOIN pg_class i ON i.oid = x.indexrelid
					JOIN pg_namespace n ON n.oid = t.relnamespace
					WHERE n.nspname = current_schema() AND t.relname = ${name}::text`;
				const table: FoundTable = {
					columns: columns.map((column) => ({
						name: column.column_name,
						type: column.data_type,
						nullable: column.is_nullable === "YES",
					})),
					indexes,
				};
				return table;
			}).pipe(Effect.mapError(failure));

		const verify = (tables: ReadonlyArray<RequiredTable>) =>
			Effect.gen(function* () {
				const missing: Array<MissingPiece> = [];
				for (const table of tables) {
					missing.push(...missingPieces(table, yield* found(table.name)));
				}
				if (missing.length > 0) {
					return yield* Effect.fail(new SchemaMismatch({ missing }));
				}
			});

		const insert = (
			write: Write,
			fact: NewFact,
			index: number,
			at: number | undefined,
		) => {
			const payload = storableJson(fact) as string;
			const version = versionOf(write, fact.type);
			const statement =
				at === undefined
					? sql<FactRow>`INSERT INTO facts (entity_id, seq, kind, payload, version)
						SELECT ${write.entityId}::text, COALESCE(MAX(seq), 0) + 1, ${fact.type}::text, ${payload}::jsonb, ${version}::int4
						FROM facts WHERE entity_id = ${write.entityId}::text
						ON CONFLICT (entity_id, seq) DO NOTHING
						RETURNING entity_id, seq, kind, payload, recorded_at, version, erased_at`
					: sql<FactRow>`INSERT INTO facts (entity_id, seq, kind, payload, version)
						VALUES (${write.entityId}::text, ${at + 1 + index}::int4, ${fact.type}::text, ${payload}::jsonb, ${version}::int4)
						ON CONFLICT (entity_id, seq) DO NOTHING
						RETURNING entity_id, seq, kind, payload, recorded_at, version, erased_at`;
			const after = write.after;
			return statement.pipe(
				Effect.mapError(failure),
				Effect.flatMap((rows) =>
					rows.length > 0
						? Effect.succeed(rows.map(toFact))
						: Effect.fail(
								after === undefined
									? new UnfencedRace()
									: new StaleWrite({
											entityId: write.entityId,
											seq: after + 1 + index,
										}),
							),
				),
			);
		};

		/** Never `sql.notify`, which runs on a connection of its own and is delivered for a write that rolled back. */
		const wake = (written: ReadonlyArray<Fact>, people: StreamPeople) => {
			const tops = new Map(written.map(({ entityId, seq }) => [entityId, seq]));
			if (tops.size === 0) return Effect.void;
			const woken = sql`SELECT pg_notify(${CHANNEL}::text, md5(id) || ':' || seq)
				FROM unnest(${[...tops.keys()]}::text[], ${[...tops.values()]}::int4[]) AS t (id, seq)`;
			return people.size === 0
				? woken
				: sql`WITH kept AS (${keepPeople(sql, people)}) ${woken}`;
		};

		/**
		 * In key order, before any fact is inserted and once a transaction, so that two writing the same streams
		 * cannot deadlock.
		 */
		const holding = <A, E>(
			streams: ReadonlyArray<string>,
			body: Effect.Effect<A, E>,
		) =>
			Effect.gen(function* () {
				if (streams.length === 0) return yield* body;
				const [transaction] = Option.getOrThrow(
					yield* Effect.serviceOption(sql.transactionService),
				);
				if (appended.has(transaction)) {
					return yield* Effect.die(new Error(APPENDED));
				}
				appended.add(transaction);
				return yield* sql`SELECT pg_advisory_xact_lock(${INSTANCES_LOCK}::int4, key)
					FROM (SELECT DISTINCT hashtext(id) AS key
						FROM unnest(${streams.map((id) => segmentOf(inboxed(id) ?? id).first)}::text[]) AS id
						ORDER BY key) AS keys`.pipe(
					Effect.mapError(failure),
					Effect.andThen(body),
					Effect.onError(() => Effect.sync(() => appended.delete(transaction))),
				);
			});

		const rowsOf = (ids: ReadonlyArray<string>) =>
			ids.length === 0
				? Effect.succeed<ReadonlyArray<InstanceRow>>([])
				: sql<InstanceRow>`SELECT ${sql.literal(COLUMNS)} FROM instances
					WHERE id IN ${sql.in(ids)}`.pipe(Effect.mapError(failure));

		const inserted = (row: InstanceRow) =>
			sql`INSERT INTO instances (${sql.literal(COLUMNS)}) VALUES (${row.id}::text,
				${row.flow}::text, ${row.by}::text, ${row.thread}::text, ${row.segment}::int4,
				${row.parent}::text, ${row.started_at}::timestamptz, ${row.state}::text,
				${row.head}::int4, ${row.inbox}::int4, ${row.due}::timestamptz,
				${row.version}::text, ${JSON.stringify(row.fold)}::jsonb)`.pipe(
				Effect.mapError(failure),
			);

		const updated = (row: InstanceRow) =>
			sql`UPDATE instances SET state = ${row.state}::text, head = ${row.head}::int4,
				inbox = ${row.inbox}::int4, due = ${row.due}::timestamptz,
				fold = ${JSON.stringify(row.fold)}::jsonb
				WHERE id = ${row.id}::text`.pipe(Effect.mapError(failure));

		const wholeFrom = (id: string, journal: ReadonlyArray<Fact>, top: number) =>
			Effect.gen(function* () {
				const { row, reads } = rowAt(id, journal, visible(journal), top);
				return reads === undefined ? row : yield* settle(id, row);
			});

		const folded = (id: string) =>
			Effect.gen(function* () {
				const journal = yield* load(id);
				return yield* wholeFrom(id, journal, yield* highest(inboxOf(id)));
			});

		const settle = (id: string, row: InstanceRow) =>
			Effect.gen(function* () {
				const { reads, wakes } = wakingOf(row);
				const found = yield* firstOf({ named }, inboxOf(id), reads, wakes);
				return settled(row, found === undefined ? [] : [found]);
			});

		const keep = (
			{ ids: journals, threads }: Touched,
			landed: ReadonlyMap<string, ReadonlyArray<Fact>>,
		) =>
			Effect.gen(function* () {
				const whose = new Map<string, InstanceRow | undefined>();
				if (journals.length === 0 && threads.length === 0) return whose;
				const open = new Map<string, string>();
				for (const thread of threads) {
					const started = startedIn(thread, journals, landed);
					const found = started ?? (yield* current(thread));
					if (found === undefined) whose.set(thread, undefined);
					else open.set(thread, found);
				}
				const ids = [...new Set([...journals, ...open.values()])].sort();
				const opened = new Set(open.values());
				const standing = ids.filter((id) => !startsAFlow(landed.get(id) ?? []));
				const held = new Map(
					(yield* rowsOf(standing)).map((row) => [row.id, row]),
				);
				for (const id of ids) {
					const row = held.get(id);
					const plan = planOf(
						id,
						landed,
						row,
						opened.has(id) ? (landed.get(inboxOf(id)) ?? []) : [],
					);
					if (plan.plan === "none") continue;
					const kept =
						plan.plan === "whole"
							? yield* folded(id)
							: plan.reads === undefined
								? plan.row
								: yield* settle(id, plan.row);
					yield* row === undefined ? inserted(kept) : updated(kept);
					whose.set(segmentOf(id).first, kept);
				}
				return whose;
			});

		const heldAgainst = (
			id: string,
			kept: InstanceRow | undefined,
			journal: ReadonlyArray<Fact>,
			top: number,
			passed: boolean,
		): Effect.Effect<
			| { readonly wrong: WrongRow; readonly row?: InstanceRow | undefined }
			| undefined,
			StoreError
		> =>
			!startsAFlow(journal)
				? Effect.succeed(
						kept === undefined
							? undefined
							: { wrong: { found: "no-journal", id } },
					)
				: wholeFrom(id, journal, top).pipe(
						Effect.map((whole) => {
							const row = asKept(whole, kept, passed);
							if (kept === undefined) {
								return { wrong: { found: "no-row" as const, id }, row };
							}
							const columns = differing(kept, row);
							return columns.length === 0
								? undefined
								: { wrong: { found: "differs" as const, id, columns }, row };
						}),
						Effect.catchDefect((defect) =>
							Effect.succeed({
								wrong: {
									found: "unreadable" as const,
									id,
									problem:
										defect instanceof Error ? defect.message : String(defect),
								},
							}),
						),
					);

		const nextOf = (id: string) => nextSegment(id as FlowId);

		const refolded = (id: string, apply: boolean) =>
			sql
				.withTransaction(
					holding(
						[id],
						Effect.gen(function* () {
							const [kept] = yield* rowsOf([id]);
							const held = yield* heldAgainst(
								id,
								kept,
								yield* load(id),
								yield* highest(inboxOf(id)),
								(yield* highest(nextOf(id))) > 0,
							);
							if (
								held === undefined ||
								!apply ||
								held.wrong.found === "unreadable"
							) {
								return held?.wrong;
							}
							yield* sql`DELETE FROM instances WHERE id = ${id}::text`.pipe(
								Effect.mapError(failure),
							);
							if (held.row !== undefined) yield* inserted(held.row);
							return held.wrong;
						}),
					),
				)
				.pipe(
					Effect.mapError((error) =>
						error._tag === "SqlError" ? failure(error) : error,
					),
				);

		const suspected = (ids: ReadonlyArray<string>) =>
			Effect.gen(function* () {
				const journals = byEntity(
					(yield* sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
						FROM facts WHERE entity_id = ANY(${[...ids]}::text[])`).map(toFact),
				);
				const tops = new Map(
					(yield* sql<{
						readonly id: string;
						readonly top: number;
					}>`SELECT entity_id AS id, max(seq)::int4 AS top FROM facts
						WHERE entity_id = ANY(${ids.flatMap((id) => [inboxOf(id), nextOf(id)])}::text[])
						GROUP BY entity_id`).map(({ id, top }) => [id, top]),
				);
				const kept = new Map((yield* rowsOf(ids)).map((row) => [row.id, row]));
				const seem: Array<string> = [];
				for (const id of ids) {
					const held = yield* heldAgainst(
						id,
						kept.get(id),
						journals.get(id) ?? [],
						tops.get(inboxOf(id)) ?? 0,
						tops.has(nextOf(id)),
					);
					if (held !== undefined) seem.push(id);
				}
				return seem;
			});

		const refoldRows: PostgresStore["refoldRows"] = ({
			apply,
			page = REFOLD_PAGE,
		}) =>
			Effect.gen(function* () {
				const wrong: Array<WrongRow> = [];
				const refoldEach = (ids: ReadonlyArray<string>) =>
					Effect.gen(function* () {
						for (const id of ids) {
							const found = yield* refolded(id, apply);
							if (found !== undefined) wrong.push(found);
						}
					});
				let read = 0;
				let after = { tx: "0", id: "0" };
				for (;;) {
					const starts = yield* sql<{
						readonly entity_id: string;
						readonly tx: string;
						readonly id: string;
					}>`SELECT entity_id, facts.tx::text AS tx, facts.id::text AS id FROM facts
						WHERE kind = 'flow_started'::text AND seq = 1
						AND (facts.tx, facts.id) > (${after.tx}::bigint, ${after.id}::bigint)
						ORDER BY facts.tx, facts.id LIMIT ${page}::int4`;
					const ids = starts
						.map(({ entity_id }) => entity_id)
						.filter((id) => isFlowId(id));
					read += ids.length;
					if (ids.length > 0) yield* refoldEach(yield* suspected(ids));
					const last = starts.at(-1);
					if (last === undefined || starts.length < page) break;
					after = last;
				}
				for (let last = ""; ; ) {
					const alone = (yield* sql<{
						readonly id: string;
					}>`SELECT id FROM instances AS i WHERE id > ${last}::text
						AND NOT EXISTS (SELECT 1 FROM facts WHERE entity_id = i.id
							AND seq = 1 AND kind = 'flow_started'::text)
						ORDER BY id LIMIT ${page}::int4`).map(({ id }) => id);
					yield* refoldEach(alone);
					const end = alone.at(-1);
					if (end === undefined || alone.length < page) break;
					last = end;
				}
				return { read, wrong };
			}).pipe(
				Effect.mapError((error) =>
					error._tag === "SqlError" ? failure(error) : error,
				),
			);

		const openRows = (
			requests: ReadonlyArray<string>,
			addresses: ReadonlyArray<string>,
		) =>
			requests.length === 0
				? Effect.void
				: sql`INSERT INTO open_requests (address, opened)
					SELECT u.address, f.id FROM unnest(${requests}::text[], ${addresses}::text[]) AS u (request, address)
					JOIN facts AS f ON f.entity_id = u.request AND f.seq = 1`.pipe(
						Effect.asVoid,
						Effect.mapError(failure),
					);

		const projectOpenRequests = (written: ReadonlyArray<Fact>) =>
			Effect.gen(function* () {
				const ids = movedRequests(written);
				if (ids.length === 0) return;
				const landed = byEntity(written);
				const standing: Array<string> = [];
				const requests: Array<string> = [];
				const addresses: Array<string> = [];
				for (const id of ids) {
					const own = landed.get(id) ?? [];
					const opens = own[0]?.seq === 1;
					if (!opens) standing.push(id);
					const facts = opens ? own : yield* load(id);
					for (const address of projectOpenRequest(visible(facts))) {
						requests.push(id);
						addresses.push(address);
					}
				}
				if (standing.length > 0) {
					yield* sql`DELETE FROM open_requests WHERE opened IN (SELECT id FROM facts
						WHERE entity_id = ANY(${standing}::text[]) AND seq = 1)`.pipe(
						Effect.mapError(failure),
					);
				}
				yield* openRows(requests, addresses);
			});

		const peopleIn = (written: ReadonlyArray<Fact>) =>
			Effect.try({
				try: () => peopleOf(marked, written),
				catch: (cause) => new StoreError({ cause }),
			});

		const lengthOr = (cause: SqlError.SqlError) =>
			new StoreError({ cause: lengthRefused(cause) });

		const flows = flowsByName(options?.flows ?? []);

		const begunFlows = new Set<string>();

		const keepAndWake = (written: ReadonlyArray<Fact>, whose: KnownRows) =>
			Effect.gen(function* () {
				const found = yield* flowPeopleIn(sql, flows, written, whose);
				yield* wake(
					written,
					joined([...(yield* peopleIn(written)), ...found.people]),
				);
				const first = [...found.flows]
					.filter((name) => !begunFlows.has(name))
					.sort();
				if (first.length > 0) {
					yield* beginFlows(
						sql,
						flows,
						first,
						written
							.filter(({ kind }) => kind === "flow_started")
							.map(({ entityId }) => entityId),
					);
				}
				return first;
			}).pipe(
				Effect.catchTag("SqlError", (cause) => Effect.fail(lengthOr(cause))),
			);

		const begun = new Set<string>();

		const beginKinds = (written: ReadonlyArray<Fact>) =>
			Effect.gen(function* () {
				const first = [...new Set(written.map(({ kind }) => kind))]
					.filter((kind) => !begun.has(kind))
					.sort();
				if (first.length === 0) return;
				const textOf = (kind: string) =>
					marked.get(kind)?.text ?? KIND_TEXTS.get(kind) ?? "";
				const known = first.filter((kind) => textOf(kind) !== "");
				if (known.length > 0) {
					yield* sql`INSERT INTO person_marks (kind, marks)
						SELECT k.kind, k.marks FROM unnest(${known}::text[],
							${known.map(textOf)}::text[]) AS k (kind, marks)
						WHERE NOT EXISTS (SELECT 1 FROM facts WHERE facts.kind = k.kind
							AND facts.tx <> (pg_current_xact_id()::text)::bigint)
						ON CONFLICT (kind) DO NOTHING`;
				}
				yield* sql`DELETE FROM person_marks AS m
					USING unnest(${first}::text[], ${first.map(textOf)}::text[]) AS k (kind, marks)
					WHERE m.kind = k.kind AND m.marks <> k.marks`;
			}).pipe(Effect.mapError(lengthOr));

		const rebuildOpenRequests = sql
			.withTransaction(
				Effect.gen(function* () {
					yield* sql`LOCK TABLE open_requests IN EXCLUSIVE MODE`;
					yield* sql`DELETE FROM open_requests`;
					let written = 0;
					let after = "";
					for (;;) {
						const facts =
							(yield* sql<FactRow>`WITH batch AS (SELECT entity_id FROM facts
								WHERE kind = 'request_opened'::text AND entity_id > ${after}::text AND seq = 1
								ORDER BY entity_id LIMIT ${OPEN_REQUESTS_BATCH}::int8)
							SELECT f.entity_id, f.seq, f.kind, f.payload, f.recorded_at, f.version, f.erased_at
							FROM batch JOIN facts AS f ON f.entity_id = batch.entity_id
							ORDER BY batch.entity_id, f.seq`).map(toFact);
						const batch = byEntity(facts);
						const requests: Array<string> = [];
						const addresses: Array<string> = [];
						for (const [id, held] of batch) {
							for (const address of projectOpenRequest(visible(held))) {
								requests.push(id);
								addresses.push(address);
							}
						}
						yield* openRows(requests, addresses);
						written += requests.length;
						const last = [...batch.keys()].at(-1);
						if (batch.size < OPEN_REQUESTS_BATCH || last === undefined) {
							return written;
						}
						after = last;
					}
				}),
			)
			.pipe(
				Effect.mapError((error) =>
					error._tag === "SqlError" ? failure(error) : error,
				),
			);

		/** Last in the transaction: an append that holds a bucket's row then waits for no other lock, so none deadlocks on it. */
		const keepCosts = (written: ReadonlyArray<Fact>) =>
			projectCosts(sql, load, written).pipe(
				Effect.catchTag("SqlError", (cause) => Effect.fail(failure(cause))),
			);

		const once = (
			writes: ReadonlyArray<Write>,
			began: Set<string>,
			options?: AppendOptions,
		) =>
			endedWithin(
				sql.withTransaction(
					holding(
						writes.map(({ entityId }) => entityId),
						Effect.gen(function* () {
							const written: Array<Fact> = [];
							for (const write of writes) {
								const extra = write.derive?.(written) ?? {};
								const landed = (yield* Effect.forEach(
									write.facts,
									(fact, index) =>
										insert(write, { ...fact, ...extra }, index, write.after),
								)).flat();
								written.push(...landed);
							}
							const whose = yield* keep(touchedBy(writes), byEntity(written));
							yield* projectOpenRequests(written);
							for (const name of yield* keepAndWake(written, whose))
								began.add(name);
							yield* beginKinds(written);
							yield* fencedAlone(writes);
							for (const project of options?.inline ?? []) {
								yield* project(written).pipe(
									Effect.mapError(
										(cause) => new StoreError({ cause: lengthRefused(cause) }),
									),
								);
							}
							for (const staged of options?.statements ?? []) {
								const [text, parameters] = staged.statement(sql).compile(true);
								const ran = yield* Effect.result(
									sql.unsafe(text, parameters.map(storableParameter)).raw,
								);
								if (ran._tag === "Failure") {
									return yield* Effect.fail(
										new StoreError({
											cause:
												staged.held !== undefined &&
												ran.failure.reason._tag === "UniqueViolation"
													? new StatementRefused({ refusal: staged.held })
													: lengthRefused(ran.failure),
										}),
									);
								}
								if (staged.none === undefined) continue;
								const rows = rowCountOf(ran.success);
								if (rows === undefined) {
									return yield* Effect.die(
										new Error(
											"append: a staged statement's result carries no count of its rows, so its none cannot be told; next: run it on postgresStore",
										),
									);
								}
								if (rows === 0) {
									return yield* Effect.fail(
										new StoreError({
											cause: new StatementRefused({ refusal: staged.none }),
										}),
									);
								}
							}
							yield* keepCosts(written);
							return written;
						}),
					),
				),
				options?.within,
			).pipe(
				Effect.mapError((error) =>
					error._tag === "SqlError" ? failure(error) : error,
				),
			);

		const fencedAlone = (writes: ReadonlyArray<Write>) =>
			Effect.forEach(
				writes.filter(
					(write) => write.facts.length === 0 && write.after !== undefined,
				),
				(write) =>
					Effect.flatMap(highest(write.entityId), (top) =>
						top === write.after
							? Effect.void
							: Effect.fail(
									new StaleWrite({
										entityId: write.entityId,
										seq: (write.after ?? 0) + 1,
									}),
								),
					),
				{ discard: true },
			);

		/** An unfenced write's race is run again with no bound: each loss is another transaction's commit. */
		const append = (
			writes: ReadonlyArray<Write>,
			options?: AppendOptions,
		): Effect.Effect<ReadonlyArray<Fact>, StaleWrite | StoreError> =>
			Effect.gen(function* () {
				const both = badVersion(writes);
				if (both !== undefined) return yield* Effect.die(both);
				const loose = looseFence(writes);
				if (loose !== undefined) return yield* Effect.die(loose);
				const statements = options?.statements ?? [];
				const refused = statements
					.map((staged) => refusedWord(staged.statement(sql).compile()[0]))
					.find((word) => word !== undefined);
				if (refused !== undefined) {
					return yield* Effect.die(
						new Error(
							`append: a staged statement begins ${refused === "" ? "with no word" : refused}, and a staged statement is one INSERT, UPDATE, DELETE, MERGE, WITH or SELECT, its commit the run's; next: stage the write alone, and leave the transaction to the commit`,
						),
					);
				}
				let deadlocked = false;
				for (;;) {
					const began = new Set<string>();
					const tried = yield* Effect.result(once(writes, began, options));
					if (tried._tag === "Success") {
						for (const { kind } of tried.success) begun.add(kind);
						for (const name of began) begunFlows.add(name);
						return tried.success;
					}
					const failure = tried.failure;
					if (failure instanceof UnfencedRace) continue;
					if (statements.length > 0 && isDeadlock(failure)) {
						if (!deadlocked) {
							deadlocked = true;
							continue;
						}
						return yield* Effect.fail(
							new StoreError({
								cause: new StatementRefused({ refusal: DEADLOCKED }),
							}),
						);
					}
					return yield* Effect.fail(failure);
				}
			});

		const load = (
			entityId: string,
			range?: {
				readonly after?: number | undefined;
				readonly upTo?: number | undefined;
			},
		) => {
			const above = range?.after;
			const upTo = range?.upTo;
			const statement =
				above === undefined && upTo === undefined
					? sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
						FROM facts WHERE entity_id = ${entityId}::text ORDER BY seq`
					: above === undefined
						? sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
							FROM facts WHERE entity_id = ${entityId}::text AND seq <= ${upTo}::int4
							ORDER BY seq`
						: upTo === undefined
							? sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
								FROM facts WHERE entity_id = ${entityId}::text AND seq > ${above}::int4
								ORDER BY seq`
							: sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
								FROM facts WHERE entity_id = ${entityId}::text AND seq > ${above}::int4
								AND seq <= ${upTo}::int4 ORDER BY seq`;
			return statement.pipe(
				Effect.map((rows) => rows.map(toFact)),
				Effect.mapError(failure),
			);
		};

		const highest = (entityId: string) =>
			sql<{
				readonly n: number;
			}>`SELECT coalesce(max(seq), 0)::int4 AS n FROM facts WHERE entity_id = ${entityId}::text`.pipe(
				Effect.map((rows) => Number(rows[0]?.n ?? 0)),
				Effect.mapError(failure),
			);

		const highestOfKind = (entityId: string, kind: string) =>
			sql<{
				readonly n: number;
			}>`SELECT coalesce(max(seq), 0)::int4 AS n FROM facts
				WHERE kind = ${kind}::text AND entity_id = ${entityId}::text`.pipe(
				Effect.map((rows) => Number(rows[0]?.n ?? 0)),
				Effect.mapError(failure),
			);

		const named = (
			entityId: string,
			reads: ReadonlyArray<readonly [string, number]>,
			limit: number,
		) => {
			const every = reads.find(([name]) => name === EVERY);
			return every === undefined
				? byName(entityId, reads, limit)
				: sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at FROM facts
						WHERE entity_id = ${entityId}::text AND seq > ${every[1]}::int4
						AND kind = 'message_received' ORDER BY seq LIMIT ${limit}::int4`.pipe(
						Effect.map((rows) => rows.map(toFact)),
						Effect.mapError(failure),
					);
		};

		const byName = (
			entityId: string,
			reads: ReadonlyArray<readonly [string, number]>,
			limit: number,
		) =>
			sql<FactRow>`SELECT f.entity_id, f.seq, f.kind, f.payload, f.recorded_at, f.version, f.erased_at
				FROM jsonb_to_recordset(${JSON.stringify(reads.map(([name, after]) => ({ name, after })))}::jsonb)
					AS r(name text, after int4)
				CROSS JOIN LATERAL (SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
					FROM facts WHERE entity_id = ${entityId}::text AND kind = 'message_received'
					AND payload->>'name' = r.name AND seq > r.after
					ORDER BY seq LIMIT ${limit}::int4) AS f
				ORDER BY f.seq`.pipe(
				Effect.map((rows) => rows.map(toFact)),
				Effect.mapError(failure),
			);

		const current = (first: string) =>
			sql<{
				readonly id: string;
			}>`SELECT id FROM instances WHERE thread = ${first}::text
				ORDER BY segment DESC LIMIT 1`.pipe(
				Effect.map((rows) => rows[0]?.id),
				Effect.mapError(failure),
			);

		const keyed = (entityId: string, key: string) =>
			sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at FROM facts
				WHERE entity_id = ${entityId}::text AND kind = 'message_received'
				AND payload ? 'key' AND payload->>'key' = ${key}::text`.pipe(
				Effect.map((rows) => rows.map(toFact)[0]),
				Effect.mapError(failure),
			);

		/** The cut's `recorded_at` is compared in SQL: a `Date` would lose its microseconds. */
		const fork = (entityId: string, upTo: number, tag: string) =>
			sql
				.withTransaction(
					Effect.gen(function* () {
						const journal =
							(yield* sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
							FROM facts WHERE entity_id = ${entityId}::text ORDER BY seq`).map(
								toFact,
							);
						const head = journal.filter((fact) => fact.seq <= upTo);
						const map = forkMap(entityId, head, tag);
						const ceiling = ceilings(journal, upTo);
						const params: Array<unknown> = [entityId, upTo, ...map.flat()];
						const rewrite = (column: string) =>
							map.reduce(
								(text, _, i) =>
									`replace(${text}, to_jsonb($${3 + 2 * i}::text)::text, to_jsonb($${4 + 2 * i}::text)::text)`,
								`${column}::text`,
							);
						const target = childOf(entityId, tag);
						const targets = map.map(([, to]) => to);
						return yield* holding(
							targets,
							Effect.gen(function* () {
								const [taken] = yield* sql<{
									readonly entity_id: string;
									readonly seq: number;
								}>`SELECT entity_id, seq FROM facts
									WHERE entity_id = ANY(${targets}::text[])
									ORDER BY array_position(${targets}::text[], entity_id), seq LIMIT 1`;
								if (taken !== undefined) {
									return yield* Effect.fail(
										new StaleWrite({
											entityId: taken.entity_id,
											seq: taken.seq,
										}),
									);
								}
								const copied: Array<FactRow> = [
									...(yield* sql.unsafe<FactRow>(
										`INSERT INTO facts (entity_id, seq, kind, payload, recorded_at, version, erased_at)
								SELECT $4::text, seq, kind, (${rewrite("payload")})::jsonb, recorded_at, version, erased_at
								FROM facts WHERE entity_id = $1::text AND seq <= $2::int4 ORDER BY seq
								RETURNING entity_id, seq, kind, payload, recorded_at, version, erased_at`,
										params,
									)),
								];
								const domain = map.slice(1);
								if (domain.length > 0) {
									const values = domain
										.map(
											(_, i) =>
												`($${5 + 2 * i}::text, $${6 + 2 * i}::text, $${3 + 2 * map.length + i}::int4)`,
										)
										.join(", ");
									copied.push(
										...(yield* sql.unsafe<FactRow>(
											`INSERT INTO facts (entity_id, seq, kind, payload, recorded_at, version, erased_at)
									SELECT m.new_id, f.seq, f.kind, (${rewrite("f.payload")})::jsonb, f.recorded_at, f.version, f.erased_at
									FROM facts f JOIN (VALUES ${values}) AS m(old_id, new_id, ceiling) ON f.entity_id = m.old_id
									WHERE f.recorded_at <= (SELECT recorded_at FROM facts
										WHERE entity_id = $1::text AND seq <= $2::int4 ORDER BY seq DESC LIMIT 1)
									AND (m.ceiling IS NULL OR f.seq <= m.ceiling)
									ORDER BY f.id
									RETURNING entity_id, seq, kind, payload, recorded_at, version, erased_at`,
											[
												...params,
												...domain.map(([from]) => ceiling.get(from) ?? null),
											],
										)),
									);
								}
								const whose = yield* keep(
									touchedBy(targets.map((entityId) => ({ entityId }))),
									byEntity(copied.map(toFact)),
								);
								yield* projectOpenRequests(copied.map(toFact));
								yield* keepAndWake(copied.map(toFact), whose);
								yield* beginKinds(copied.map(toFact));
								yield* keepCosts(copied.map(toFact));
								return { id: target, entities: domain.map(([, to]) => to) };
							}),
						);
					}),
				)
				.pipe(
					Effect.mapError((error) =>
						error._tag === "SqlError" ? failure(error) : error,
					),
				);

		const noLaterThan = (
			entityId: string,
			point: { readonly entityId: string; readonly seq: number },
		) =>
			sql<{ readonly seq: number }>`SELECT seq FROM facts
				WHERE entity_id = ${entityId}::text AND recorded_at <= (SELECT recorded_at FROM facts
					WHERE entity_id = ${point.entityId}::text AND seq = ${point.seq}::int4)
				ORDER BY seq`.pipe(
				Effect.map((rows) => rows.map((row) => row.seq)),
				Effect.mapError(failure),
			);

		const instance = (id: string) =>
			sql<Omit<InstanceRow, "fold">>`SELECT ${sql.literal(INSTANCE_COLUMNS)}
				FROM instances WHERE id = ${id}::text`.pipe(
				Effect.map(([row]) =>
					row === undefined ? undefined : instanceOf(row),
				),
				Effect.mapError(failure),
			);

		const rows = (ids: ReadonlyArray<string>) =>
			sql<InstanceRow>`SELECT ${sql.literal(COLUMNS)} FROM instances
				WHERE id = ANY(${[...ids]}::text[]) ORDER BY id COLLATE "C"`.pipe(
				Effect.map((found) => found.map(readOf)),
				Effect.mapError(failure),
			);

		const clock = sql<{
			readonly t: string | number | bigint;
		}>`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::int8 AS t`.pipe(
			Effect.map((rows) => Number(rows[0]?.t)),
			Effect.mapError(failure),
		);

		const after = (entityId: string, last: number) =>
			sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at
				FROM facts WHERE entity_id = ${entityId}::text AND seq > ${last}::int4 ORDER BY seq`.pipe(
				Effect.map((rows) => rows.map(toFact)),
				Effect.mapError(failure),
			);

		/** The wakes subscribed to, then the listener held, then the first read: no fact falls between. */
		const subscribe = (entityId: string, options: SubscribeOptions) =>
			Stream.callback<Fact, StoreError>((out) =>
				Effect.gen(function* () {
					const digest = digestOf(entityId);
					let last = options.from;
					const fill = Effect.gen(function* () {
						for (;;) {
							const read = yield* Effect.result(after(entityId, last));
							if (read._tag === "Success") {
								for (const fact of read.success) {
									deliver(entityId, last, fact);
									last = fact.seq;
									yield* Queue.offer(out, fact);
								}
								return;
							}
							yield* Effect.sleep(SWEEP_INTERVAL);
						}
					});
					const woken = yield* PubSub.subscribe(wakes);
					yield* RcRef.get(listener);
					yield* fill;
					for (;;) {
						const wake = yield* PubSub.take(woken);
						if (
							wake === LISTENING ||
							(wake.digest === digest && wake.seq > last)
						) {
							yield* fill;
						}
					}
				}),
			);

		/** Subscribed before the listener is held, so that no wake is published between. */
		const heard = Effect.gen(function* () {
			const woken = yield* PubSub.subscribe(wakes);
			yield* RcRef.get(listener);
			return Stream.fromSubscription(woken);
		});

		return guarded({
			sql,
			maxConnections: options?.maxConnections ?? POOL_SIZE,
			...(options?.callerStatement === undefined
				? {}
				: { callerStatement: options.callerStatement }),
			modules: {
				facts: options?.facts ?? [],
				rebuilds: options?.rebuilds ?? [],
				flows: options?.flows ?? [],
			},
			setup,
			verify,
			append,
			load,
			highest,
			highestOfKind,
			keyed,
			named,
			current,
			noLaterThan,
			clock,
			fork,
			subscribe,
			instance,
			rows,
			instances: (query: InstancesQuery) => instancesOn(sql, query),
			waitingFor: (query: WaitingQuery) => waitingOn(sql, query),
			waitingCount: (query: WaitingCountQuery) => waitingCountOn(sql, query),
			rebuildOpenRequests,
			refoldRows,
			refoldCosts: ({ apply }) =>
				refoldCosts(sql, apply).pipe(Effect.mapError(failure)),
			wakes: heard,
		});
	});

export const firstOf = (
	store: Pick<Store, "named">,
	entityId: string,
	reads: ReadonlyArray<readonly [string, number]>,
	accepts: (fact: Fact) => boolean,
): Effect.Effect<Fact | undefined, StoreError> =>
	Effect.gen(function* () {
		let found: Fact | undefined;
		let pending = reads;
		while (pending.length > 0) {
			const page = yield* store.named(entityId, pending, NAMED_PAGE);
			const next: Array<readonly [string, number]> = [];
			for (const [name] of pending) {
				const own =
					name === EVERY
						? page
						: page.filter((fact) => fact.payload.name === name);
				let more = own.length === NAMED_PAGE;
				for (const fact of own) {
					if (found !== undefined && fact.seq > found.seq) {
						more = false;
						break;
					}
					if (accepts(fact)) {
						found = fact;
						more = false;
						break;
					}
				}
				const last = own.at(-1);
				if (more && last !== undefined) next.push([name, last.seq]);
			}
			pending = next;
		}
		return found;
	});

export const deliver = (entityId: string, last: number, fact: Fact): void => {
	if (fact.seq !== last + 1) {
		throw new Error(
			`subscription to ${entityId}: seq ${fact.seq} delivered after ${last}`,
		);
	}
};

export const visible = <
	F extends {
		readonly seq: number;
		readonly kind: string;
		readonly payload: { readonly [key: string]: unknown };
	},
>(
	facts: ReadonlyArray<F>,
): Array<F> => {
	let kept: Array<F> = [];
	for (const fact of [...facts].sort((a, b) => a.seq - b.seq)) {
		if (fact.kind === "rewound") {
			const to = Number(fact.payload.to);
			kept = kept.filter((held) => held.seq <= to);
		} else {
			kept.push(fact);
		}
	}
	return kept;
};

export interface ModuleFacts<F> extends Schema.Decoder<F> {
	readonly members: ReadonlyArray<
		Schema.Decoder<F> & {
			readonly fields: { readonly type: { readonly literal: unknown } };
		}
	>;
}

export class FactUnreadable extends Data.TaggedError("FactUnreadable")<{
	readonly entityId: string;
	readonly seq: number;
	readonly kind: string;
	readonly version: number;
	readonly issues: string;
	readonly unquoted?: string | undefined;
	readonly next: string;
}> {
	#words(issues: string): string {
		return `fact ${this.seq} of ${this.entityId}, a ${this.kind}, does not parse at version ${this.version}: ${issues}; next: ${this.next}`;
	}
	override get message(): string {
		return this.#words(this.issues);
	}
	get told(): string {
		return this.#words(this.unquoted ?? this.issues);
	}
}

export interface FactEvolution {
	readonly versions: { readonly [kind: string]: number };
	readonly upcast: {
		readonly [step: string]: (payload: never) => unknown;
	};
}

const standardIssues = SchemaIssue.makeFormatterStandardSchemaV1();

export const issueList = (
	issue: SchemaIssue.Issue,
): ReadonlyArray<{
	readonly at: ReadonlyArray<PropertyKey>;
	readonly text: string;
}> =>
	standardIssues(issue).issues.map(({ path = [], message }) => {
		const at = path.map((each) => (typeof each === "object" ? each.key : each));
		return {
			at,
			text:
				at.length === 0 ? message : `${at.map(String).join(".")}: ${message}`,
		};
	});

export const issuesText = (issue: SchemaIssue.Issue): string =>
	issueList(issue)
		.map((each) => each.text)
		.join("; ");

type Readable = {
	readonly entityId: string;
	readonly seq: number;
	readonly kind: string;
	readonly payload: unknown;
	readonly version: number;
};

export const upcasted = (fact: Readable, evolution: FactEvolution) => {
	const { kind, version } = fact;
	const current = evolution.versions[kind] ?? 1;
	const unreadable = (issues: string, next: string, unquoted?: string) =>
		new FactUnreadable({
			entityId: fact.entityId,
			seq: fact.seq,
			kind,
			version,
			issues,
			...(unquoted === undefined ? {} : { unquoted }),
			next,
		});
	if (!Number.isInteger(version) || version < 1) {
		throw unreadable(
			"its version is not a whole number of at least 1",
			"read the facts table's version column with each fact (its default is 1)",
		);
	}
	if (version > current) {
		throw unreadable(
			`the module's facts.ts reads ${kind} at version ${current}`,
			`give the module's facts.ts version ${version} of ${kind}, or run the code that recorded it`,
		);
	}
	let payload: unknown = fact.payload;
	for (let from = version; from < current; from++) {
		const step = `${kind}@${from}`;
		const upcaster = evolution.upcast[step] as
			| ((payload: unknown) => unknown)
			| undefined;
		if (upcaster === undefined) {
			throw unreadable(
				`no upcaster ${step} on the way to version ${current}`,
				`add upcast["${step}"] to the module's facts.ts, reading a ${kind} at version ${from} as one at ${from + 1}`,
			);
		}
		try {
			payload = upcaster(payload);
		} catch (error) {
			throw unreadable(
				`upcast["${step}"] threw: ${error instanceof Error ? error.message : String(error)}`,
				`mend upcast["${step}"] in the module's facts.ts`,
				`upcast["${step}"] threw`,
			);
		}
		const type = (payload as { readonly type?: unknown } | null | undefined)
			?.type;
		if (type !== kind) {
			throw unreadable(
				`upcast["${step}"] gave ${JSON.stringify(type)}, not a ${kind}`,
				`mend upcast["${step}"] in the module's facts.ts: an upcaster keeps its kind`,
				`upcast["${step}"] gave another kind than ${kind}`,
			);
		}
	}
	return { payload, unreadable, current };
};

export interface MarkedFacts extends FactEvolution {
	readonly Fact: Schema.Decoder<unknown>;
	readonly marks: ReadonlyArray<Mark>;
}

export type MarkedKinds = ReadonlyMap<
	string,
	KindMarks & { readonly module: MarkedFacts }
>;

export const markedKinds = (
	modules: ReadonlyArray<MarkedFacts>,
): MarkedKinds => {
	const kinds = new Map<string, KindMarks & { readonly module: MarkedFacts }>();
	for (const module of modules) {
		for (const [kind, marks] of marksByKind(module.marks)) {
			if (kinds.has(kind)) {
				throw new Error(
					`two modules mark facts of kind ${kind}; next: give one of them another kind`,
				);
			}
			kinds.set(kind, { ...marks, module });
		}
	}
	return kinds;
};

export const peopleOf = (
	kinds: MarkedKinds,
	facts: ReadonlyArray<Readable>,
): StreamPeople =>
	joined(
		facts.flatMap((fact) => {
			const kind = kinds.get(fact.kind);
			return kind === undefined
				? []
				: [
						[
							fact.entityId,
							kind.peopleIn(upcasted(fact, kind.module).payload),
						] as const,
					];
		}),
	);

export const readFact = <F>(
	fact: Readable,
	schema: ModuleFacts<F>,
	evolution: FactEvolution,
): F | undefined => {
	const { kind, version } = fact;
	const member = schema.members.find(
		(each) => each.fields.type.literal === kind,
	);
	if (member === undefined) return undefined;
	const { payload, unreadable, current } = upcasted(fact, evolution);
	const parsed = Schema.decodeUnknownResult(member, { errors: "all" })(payload);
	if (parsed._tag === "Success") return parsed.success;
	const { issue } = parsed.failure;
	const fields = new Set(
		issueList(issue).map(({ at: [field] }) =>
			field !== undefined && Object.hasOwn(member.fields, field)
				? `the field ${String(field)}`
				: "the payload as a whole",
		),
	);
	throw unreadable(
		issuesText(issue),
		version === current
			? `give the module's facts.ts a shape that reads it: a changed shape bumps ${kind}'s version in versions and adds upcast["${kind}@${version}"]`
			: `mend the module's facts.ts so its upcasters read version ${version} as a ${kind} its shape parses`,
		[...fields].join(", "),
	);
};

export const rebuild = <S>(
	store: Store,
	entityId: string,
	apply: (state: S, fact: Fact) => S,
	initial: S,
): Effect.Effect<S, StoreError> =>
	store
		.load(entityId)
		.pipe(
			Effect.map((facts) =>
				visible(facts).reduce((state, fact) => apply(state, fact), initial),
			),
		);

export const rebuildEqualsLive = <S>(
	store: Store,
	entityId: string,
	apply: (state: S, fact: Fact) => S,
	initial: S,
	live: S,
): Effect.Effect<
	{ readonly equal: boolean; readonly rebuilt: S; readonly live: S },
	StoreError
> =>
	rebuild(store, entityId, apply, initial).pipe(
		Effect.map((rebuilt) => ({
			equal: isDeepStrictEqual(rebuilt, live),
			rebuilt,
			live,
		})),
	);

export const rewind = (
	store: Store,
	entityId: string,
	upTo: number,
): Effect.Effect<ReadonlyArray<Fact>, StaleWrite | StoreError> =>
	Effect.gen(function* () {
		const raw = yield* store.load(entityId);
		const highest = (facts: ReadonlyArray<Fact>) =>
			facts.reduce((max, fact) => Math.max(max, fact.seq), 0);
		const shown = visible(raw);
		const writes: Array<Write> = [
			{
				entityId,
				facts: [{ type: "rewound", to: upTo }],
				after: highest(raw),
			},
		];
		if (startsAFlow(shown)) {
			if (upTo < 1) {
				return yield* Effect.die(
					new Error(
						`${entityId} is a flow: a rewind to ${upTo} would hide its flow_started`,
					),
				);
			}
			const inbox = yield* store.load(inboxOf(entityId));
			const erasure = erasedIn([...raw, ...inbox]);
			if (erasure !== undefined) {
				return yield* Effect.die(
					new Error(
						`${entityId} is ${erasure.words}: a rewind would run its body on what is left; next: start a new flow`,
					),
				);
			}
			const point = shown.filter((fact) => fact.seq <= upTo).at(-1);
			const hidden = shown.filter((fact) => fact.seq > upTo);
			const ceiling = ceilings(hidden, upTo);
			for (const entity of stepEntities(hidden)) {
				const facts = yield* store.load(entity);
				const held = visible(facts);
				const seqs = new Set(
					point === undefined
						? []
						: yield* store.noLaterThan(entity, { entityId, seq: point.seq }),
				);
				const top = ceiling.get(entity) ?? Number.POSITIVE_INFINITY;
				const to = highest(
					held.filter((fact) => seqs.has(fact.seq) && fact.seq <= top),
				);
				if (held.some((fact) => fact.seq > to)) {
					writes.push({
						entityId: entity,
						facts: [{ type: "rewound", to }],
						after: highest(facts),
					});
				}
			}
		}
		return yield* store.append(writes);
	});
