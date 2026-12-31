// Only `states.ts` is imported here, so that `@psytogen/flow/schema` loads neither Effect nor a database driver.

import {
	FLOW_ENDS,
	type FlowEnd,
	OPEN_STATES,
	type OpenState,
} from "./states.js";

export const MOST_SEQ = 2_147_483_647;

export const ENDED_AT = "(fold #> '{now,end,at}'::text[])";

export const ENDED_ROWS = `state = ANY (ARRAY[${FLOW_ENDS.map((end) => `'${end}'::text`).join(", ")}])`;

const ENDED_FROM_OUTSIDE = `UPDATE instances SET state = '${"ended" satisfies FlowEnd}', fold = jsonb_set(fold, '{now,how}', '"${"ended" satisfies FlowEnd}"') WHERE state = '${"failed" satisfies FlowEnd}' AND (SELECT payload ? 'reason' FROM facts WHERE entity_id = instances.id AND seq = (instances.fold #>> '{now,end,seq}'::text[])::integer)`;

export const ENDED_ORDER = [ENDED_AT, 'id COLLATE "C"'] as const;

export const OPEN_ROWS = `state = ANY (ARRAY[${OPEN_STATES.map((state) => `'${state}'::text`).join(", ")}])`;

export const DUE_LAST = "COALESCE(due, 'infinity'::timestamp with time zone)";

export const OPEN_ORDER = [DUE_LAST, 'id COLLATE "C"'] as const;

export const NOT_CLOSED = `state <> '${"closed" satisfies FlowEnd}'::text`;

export const CHILD_ROWS = `parent IS NOT NULL AND ${NOT_CLOSED}`;

export const HELD_ROWS = `state = '${"held" satisfies OpenState}'::text`;

export const HELD_REASON = "(fold #>> '{now,hold,payload,reason}'::text[])";

export const STARTED_ORDER = ["started_at", 'id COLLATE "C"'] as const;

export const NEWEST_STARTED_FIRST = STARTED_ORDER.map(
	(column) => `${column} DESC`,
).join(", ");

export type ColumnType =
	| "text"
	| "integer"
	| "bigint"
	| "jsonb"
	| "timestamptz"
	| "boolean";

export interface RequiredColumn {
	readonly name: string;
	readonly type: ColumnType;
	readonly nullable: boolean;
	readonly serial?: true;
	readonly default?: string;
	readonly added?: number;
	readonly fill?: string;
}

export interface RequiredKey {
	readonly name: string;
	readonly columns: readonly string[];
	readonly where?: string;
	readonly added?: number;
	readonly replaces?: readonly string[];
	readonly fill?: string;
}

export interface RequiredTable {
	readonly name: string;
	readonly columns: readonly RequiredColumn[];
	readonly primaryKey: readonly string[];
	readonly unique: readonly RequiredKey[];
	readonly indexes: readonly RequiredKey[];
	readonly added?: number;
}

const frozenKey = (key: RequiredKey): RequiredKey =>
	Object.freeze({ ...key, columns: Object.freeze([...key.columns]) });

const frozen = (table: RequiredTable): RequiredTable =>
	Object.freeze({
		name: table.name,
		columns: Object.freeze(
			table.columns.map((column) => Object.freeze({ ...column })),
		),
		primaryKey: Object.freeze([...table.primaryKey]),
		unique: Object.freeze(table.unique.map(frozenKey)),
		indexes: Object.freeze(table.indexes.map(frozenKey)),
		...(table.added === undefined ? {} : { added: table.added }),
	});

export const STARTED_VERSION =
	"(SELECT payload ->> 'version' FROM facts WHERE entity_id = instances.id AND seq = 1)";

export const requiredTables: {
	readonly facts: RequiredTable;
	readonly instances: RequiredTable;
	readonly openRequests: RequiredTable;
	readonly personStreams: RequiredTable;
	readonly personMarks: RequiredTable;
} = Object.freeze({
	facts: frozen({
		name: "facts",
		columns: [
			{ name: "id", type: "bigint", nullable: false, serial: true },
			{ name: "entity_id", type: "text", nullable: false },
			{ name: "seq", type: "integer", nullable: false },
			{ name: "kind", type: "text", nullable: false },
			{ name: "payload", type: "jsonb", nullable: false },
			{
				name: "recorded_at",
				type: "timestamptz",
				nullable: false,
				default: "now()",
			},
			{
				name: "version",
				type: "integer",
				nullable: false,
				default: "1",
				added: 2,
			},
			{
				name: "tx",
				type: "bigint",
				nullable: false,
				default: "((pg_current_xact_id())::text)::bigint",
				added: 3,
			},
			{ name: "erased_at", type: "timestamptz", nullable: true, added: 14 },
		],
		primaryKey: ["id"],
		unique: [
			{ name: "facts_entity_id_seq_key", columns: ["entity_id", "seq"] },
		],
		indexes: [
			{ name: "facts_kind_entity", columns: ["kind", "entity_id"] },
			{
				name: "facts_message_key",
				columns: ["entity_id", "(payload ->> 'key'::text)"],
				where: "kind = 'message_received'::text AND payload ? 'key'::text",
				added: 3,
			},
			{
				name: "facts_message_name",
				columns: ["entity_id", "(payload ->> 'name'::text)", "seq"],
				where: "kind = 'message_received'::text",
				added: 3,
			},
			{ name: "facts_feed", columns: ["kind", "tx", "id"], added: 3 },
			{
				name: "facts_message_from",
				columns: ["entity_id", "(payload ->> 'from'::text)", "recorded_at"],
				where:
					"kind = 'message_received'::text AND (payload ->> 'name'::text) = 'message'::text",
				added: 4,
			},
		],
	}),
	instances: frozen({
		name: "instances",
		columns: [
			{ name: "id", type: "text", nullable: false },
			{ name: "flow", type: "text", nullable: false },
			{ name: "by", type: "text", nullable: true },
			{ name: "thread", type: "text", nullable: false },
			{ name: "segment", type: "integer", nullable: false },
			{ name: "parent", type: "text", nullable: true },
			{ name: "started_at", type: "timestamptz", nullable: false },
			{ name: "state", type: "text", nullable: false },
			{ name: "head", type: "integer", nullable: false },
			{ name: "inbox", type: "integer", nullable: false },
			{ name: "due", type: "timestamptz", nullable: true },
			{ name: "fold", type: "jsonb", nullable: false },
			{
				name: "version",
				type: "text",
				nullable: false,
				added: 12,
				fill: STARTED_VERSION,
			},
		],
		primaryKey: ["id"],
		unique: [],
		indexes: [
			{ name: "instances_state", columns: ["state", "flow"] },
			{ name: "instances_due", columns: ["due", "flow"] },
			{ name: "instances_by", columns: ["by", "flow", "started_at"] },
			{ name: "instances_thread", columns: ["thread", "segment"], added: 3 },
			{
				name: "instances_open",
				columns: ["state", ...OPEN_ORDER],
				where: OPEN_ROWS,
				added: 6,
			},
			{
				name: "instances_parent",
				columns: ["parent", ...STARTED_ORDER],
				where: CHILD_ROWS,
				added: 8,
			},
			{
				name: "instances_held",
				columns: [HELD_REASON, ...OPEN_ORDER],
				where: HELD_ROWS,
				added: 10,
			},
			{
				name: "instances_over",
				columns: ["state", ...ENDED_ORDER],
				where: ENDED_ROWS,
				added: 13,
				replaces: ["instances_ended", "instances_failed"],
				fill: ENDED_FROM_OUTSIDE,
			},
			{
				name: "instances_flow_over",
				columns: ["flow", "state", ...ENDED_ORDER],
				where: ENDED_ROWS,
				added: 13,
				replaces: ["instances_flow_ended"],
			},
		],
	}),
	openRequests: frozen({
		name: "open_requests",
		columns: [
			{ name: "address", type: "text", nullable: false },
			{ name: "opened", type: "bigint", nullable: false },
		],
		primaryKey: ["address", "opened"],
		unique: [],
		indexes: [{ name: "open_requests_opened", columns: ["opened"] }],
		added: 11,
	}),
	personStreams: frozen({
		name: "person_streams",
		columns: [
			{ name: "entity_id", type: "text", nullable: false },
			{ name: "person", type: "text", nullable: false },
			{ name: "holds", type: "boolean", nullable: false },
		],
		primaryKey: ["entity_id", "person"],
		unique: [],
		indexes: [
			// With no collation: Prisma cannot state one, and would drop the index in a project's next migration.
			{ name: "person_streams_person", columns: ["person", "entity_id"] },
		],
		added: 14,
	}),
	personMarks: frozen({
		name: "person_marks",
		columns: [
			{ name: "kind", type: "text", nullable: false },
			{ name: "marks", type: "text", nullable: false },
		],
		primaryKey: ["kind"],
		unique: [],
		indexes: [],
		added: 14,
	}),
});

export const derivedTable = (name: string): RequiredTable =>
	frozen({
		name,
		columns: [
			{ name: "id", type: "text", nullable: false },
			{ name: "seq", type: "integer", nullable: false },
		],
		primaryKey: ["id"],
		unique: [],
		indexes: [],
	});

const list = (columns: readonly string[]): string => columns.join(", ");

export const statable = (key: RequiredKey): boolean =>
	key.where === undefined &&
	key.columns.every((column) => /^\w+$/.test(column));

export const statableOf = (table: RequiredTable): RequiredTable =>
	frozen({ ...table, indexes: table.indexes.filter(statable) });

export const createIndex =
	(table: RequiredTable) =>
	(key: RequiredKey): string =>
		`CREATE INDEX IF NOT EXISTS ${key.name} ON ${table.name} (${list(key.columns)})${key.where === undefined ? "" : ` WHERE ${key.where}`}`;

export const indexStatements =
	(table: RequiredTable) =>
	(key: RequiredKey): readonly string[] => [
		...(key.fill === undefined
			? []
			: [
					`${key.fill} AND to_regclass(quote_ident(current_schema()) || '.${key.name}') IS NULL`,
				]),
		createIndex(table)(key),
		...(key.replaces === undefined
			? []
			: [`DROP INDEX IF EXISTS ${key.replaces.join(", ")}`]),
	];

const columnLine = (table: RequiredTable, column: RequiredColumn): string => {
	const type = column.serial === true ? "bigserial" : column.type;
	const key =
		table.primaryKey.length === 1 && table.primaryKey[0] === column.name
			? " PRIMARY KEY"
			: column.nullable
				? ""
				: " NOT NULL";
	const value =
		column.default === undefined ? "" : ` DEFAULT ${column.default}`;
	return `\t${column.name} ${type}${key}${value}`;
};

export const formOf = (table: RequiredTable, form: number): RequiredTable =>
	frozen({
		...table,
		columns: table.columns.filter((column) => (column.added ?? 1) <= form),
		indexes: table.indexes.filter((key) => (key.added ?? 1) <= form),
	});

export const addColumn = (
	table: RequiredTable,
	column: RequiredColumn,
): string =>
	`ALTER TABLE ${table.name} ADD COLUMN IF NOT EXISTS ${columnLine(table, column).trim()}`;

export const columnStatements =
	(table: RequiredTable) =>
	(column: RequiredColumn): readonly string[] =>
		column.fill === undefined
			? [addColumn(table, column)]
			: [
					addColumn(table, { ...column, nullable: true }),
					`UPDATE ${table.name} SET ${column.name} = ${column.fill} WHERE ${column.name} IS NULL`,
					`ALTER TABLE ${table.name} ALTER COLUMN ${column.name} SET NOT NULL`,
				];

export const ddl = (table: RequiredTable): readonly string[] => {
	const lines = [
		...table.columns.map((column) => columnLine(table, column)),
		...(table.primaryKey.length > 1
			? [`\tPRIMARY KEY (${list(table.primaryKey)})`]
			: []),
		...table.unique.map((key) => `\tUNIQUE (${list(key.columns)})`),
	];
	return [
		`CREATE TABLE IF NOT EXISTS ${table.name} (\n${lines.join(",\n")}\n)`,
		...table.columns
			.filter((column) => column.added !== undefined)
			.flatMap(columnStatements(table)),
		...table.indexes.flatMap(indexStatements(table)),
	];
};
