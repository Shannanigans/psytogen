import {
	columnStatements,
	ddl,
	derivedTable,
	indexStatements,
	type RequiredColumn,
	type RequiredTable,
	requiredTables,
	statable,
} from "@psytogen/flow/schema";
import { place } from "@psytogen/mapper";

export const SCHEMA_FILE = place("schema");

export const MODELS_ANCHOR = "models";

export const PRISMA_CONFIG = "backend/prisma.config.ts";

export const PRISMA_CONFIG_ANCHOR = "prisma-config";
export const EXTERNAL_TABLES_ANCHOR = "external-tables";

export const FIRST_MIGRATION = place("migration", {
	migration: "00000000000000_psytogen",
});

const SCALARS: Readonly<
	Record<RequiredColumn["type"], { type: string; native?: string }>
> = {
	text: { type: "String" },
	integer: { type: "Int" },
	bigint: { type: "BigInt" },
	jsonb: { type: "Json" },
	timestamptz: { type: "DateTime", native: "@db.Timestamptz" },
	boolean: { type: "Boolean" },
	numeric: { type: "Decimal", native: "@db.Decimal" },
};

export function fieldName(column: string): string {
	return column.replace(/_([a-z0-9])/g, (_, next: string) =>
		next.toUpperCase(),
	);
}

function prismaDefault(sql: string): string {
	return /^(now\(\)|-?\d+|true|false)$/.test(sql)
		? sql
		: `dbgenerated(${JSON.stringify(sql)})`;
}

function fieldCells(
	table: RequiredTable,
	column: RequiredColumn,
): [string, string, string] {
	const scalar = SCALARS[column.type];
	const name = fieldName(column.name);
	const key =
		table.primaryKey.length === 1 && table.primaryKey[0] === column.name;
	const attributes = [
		...(key ? ["@id"] : []),
		...(column.serial === true
			? ["@default(autoincrement())"]
			: column.default !== undefined
				? [`@default(${prismaDefault(column.default)})`]
				: []),
		...(name !== column.name ? [`@map("${column.name}")`] : []),
		...(scalar.native !== undefined ? [scalar.native] : []),
	];
	return [
		name,
		`${scalar.type}${column.nullable ? "?" : ""}`,
		attributes.join(" "),
	];
}

function fieldList(columns: readonly string[]): string {
	return `[${columns.map(fieldName).join(", ")}]`;
}

export function prismaModel(name: string, table: RequiredTable): string[] {
	const rows = table.columns.map((column) => fieldCells(table, column));
	const nameWidth = Math.max(...rows.map(([field]) => field.length));
	const typeWidth = Math.max(...rows.map(([, type]) => type.length));
	const block = [
		...(table.primaryKey.length > 1
			? [`@@id(${fieldList(table.primaryKey)})`]
			: []),
		...table.unique.map(
			(key) => `@@unique(${fieldList(key.columns)}, map: "${key.name}")`,
		),
		...table.indexes
			.filter(statable)
			.map((key) => `@@index(${fieldList(key.columns)}, map: "${key.name}")`),
		`@@map("${table.name}")`,
	];
	return [
		`model ${name} {`,
		...rows.map(([field, type, attributes]) =>
			`  ${field.padEnd(nameWidth)} ${type.padEnd(typeWidth)} ${attributes}`.trimEnd(),
		),
		"",
		...block.map((line) => `  ${line}`),
		"}",
	];
}

const NOT_PLAIN_PLURAL = /(?:[aiosu]|[hiosvxz]e)s$/;

export function modelName(table: string): string {
	const name = fieldName(
		NOT_PLAIN_PLURAL.test(table) ? table : table.replace(/s$/, ""),
	);
	return `${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
}

export function engineModels(tables: readonly RequiredTable[]): string[] {
	return tables.flatMap((table) => [
		`// The ${table.name} table @psytogen/flow requires (its \`requiredTables\`), rendered by`,
		`// \`psytogen new\`${table.name === requiredTables.facts.name ? ": every fact of every entity, append-only" : ""}. Add to it if you`,
		"// must; never drop or change what is here: `psytogen check` compares this",
		"// model with the engine's shape, and the worker verifies the table at start.",
		...prismaModel(modelName(table.name), table),
		"",
	]);
}

export function laterMigrations(
	tables: readonly RequiredTable[],
): ReadonlyArray<readonly [string, string]> {
	const added = tables.flatMap((table) =>
		table.added === undefined
			? addedTo(table)
			: [
					{
						name: table.name,
						form: table.added,
						what: "tables",
						statements: ddl(table),
						replaces: false,
						fills:
							table.fill === undefined
								? undefined
								: ", filled from the facts there: once every process on the package before it has stopped, `psytogen refold --apply` counts what one recorded after this ran",
					},
				],
	);
	const forms = [...new Set(added.map((each) => each.form))].sort(
		(a, b) => a - b,
	);
	return forms.map((form) => {
		const these = added.filter((each) => each.form === form);
		const name = `${String(form).padStart(14, "0")}_${these.map((each) => each.name).join("_")}`;
		const statements = these.flatMap((each) =>
			each.statements.map((statement) => `${statement};`),
		);
		const what = [...new Set(these.map((each) => each.what))].join(" and ");
		const dropped = these.some((each) => each.replaces)
			? ", and the indexes it dropped there"
			: "";
		const filled = these.flatMap((each) => each.fills ?? []).join("");
		return [
			place("migration", { migration: name }),
			`-- The ${what} @psytogen/flow's shape added in its form ${form}, as its own setup adds them (\`ddl\`)${dropped}${filled}.\n${statements.join("\n\n")}\n`,
		] as const;
	});
}

function addedTo(table: RequiredTable) {
	return [
		...table.columns.flatMap((column) =>
			column.added === undefined
				? []
				: [
						{
							name:
								table.name === requiredTables.facts.name
									? column.name
									: `${table.name}_${column.name}`,
							form: column.added,
							what: "columns",
							statements: columnStatements(table)(column),
							replaces: false,
							fills:
								column.fill === undefined
									? undefined
									: ", and fills them: once it has run, a process on the package before it adds no row there",
						},
					],
		),
		...table.indexes.flatMap((key) =>
			key.added === undefined
				? []
				: [
						{
							name: key.name,
							form: key.added,
							what: "indexes",
							statements: indexStatements(table)(key),
							replaces: key.replaces !== undefined,
							fills:
								key.fill === undefined
									? undefined
									: ", the rows there brought to it first: stop every process on the package before it, since one still running writes its rows as before",
						},
					],
		),
	];
}

export function migrationSql(tables: readonly RequiredTable[]): string {
	const statements = tables.flatMap((table) =>
		ddl(table).map((statement) => `${statement};`),
	);
	return `-- The tables @psytogen/flow requires, as its own setup creates them (\`ddl\`).\n${statements.join("\n\n")}\n`;
}

export function readModelTable(table: string): RequiredTable {
	const derived = derivedTable(table);
	return {
		...derived,
		columns: [
			...derived.columns,
			{ name: "state", type: "jsonb", nullable: false },
		],
	};
}

export function readModelModel(name: string, table: string): string[] {
	return [...prismaModel(name, readModelTable(table)), ""];
}

const SQL_TYPES: Readonly<Record<RequiredColumn["type"], string>> = {
	text: "TEXT",
	integer: "INTEGER",
	bigint: "BIGINT",
	jsonb: "JSONB",
	timestamptz: "TIMESTAMPTZ",
	boolean: "BOOLEAN",
	numeric: "DECIMAL",
};

const TABLE_MAX = 58;

const AUTH_TABLES = ["user", "session", "account", "verification"] as const;

export function snake(name: string): string {
	return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

export function tableProblem(table: string, auth: boolean): string | undefined {
	if (!/^[a-z_][a-z0-9_]*$/.test(table)) {
		return `the table name "${table}" must start with a lower-case letter or "_" and hold only lower-case letters, digits and "_"`;
	}
	if (table.length > TABLE_MAX) {
		return `the table name "${table}" is longer than ${TABLE_MAX} characters: its primary key's name, ${table}_pkey, would pass Postgres's identifier limit of 63`;
	}
	if (Object.values(requiredTables).some((own) => own.name === table)) {
		return `the table name "${table}" is the store's own table`;
	}
	if (auth && (AUTH_TABLES as readonly string[]).includes(table)) {
		return `the table name "${table}" is better-auth's: with auth, ${AUTH_TABLES.join(", ").replace(/, (?=[^,]*$)/, " and ")} are its tables`;
	}
	return undefined;
}

export function tableShape(table: string): RequiredTable {
	return {
		name: table,
		columns: [
			{ name: "id", type: "text", nullable: false },
			{ name: "text", type: "text", nullable: false },
			{ name: "by", type: "text", nullable: true },
		],
		primaryKey: ["id"],
		unique: [],
		indexes: [],
	};
}

export function tableMigration(shape: RequiredTable): string {
	const table = shape.name;
	const columns = shape.columns.map(
		(column) =>
			`    "${column.name}" ${SQL_TYPES[column.type]}${column.nullable ? "" : " NOT NULL"},`,
	);
	const key = shape.primaryKey.map((column) => `"${column}"`).join(",");
	return `-- CreateTable\nCREATE TABLE "${table}" (\n${columns.join("\n")}\n\n    CONSTRAINT "${table}_pkey" PRIMARY KEY (${key})\n);\n`;
}

export function readModelMigration(table: string): string {
	return tableMigration(readModelTable(table));
}

export function migrationStamp(now: Date): string {
	return now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

export function migrationName(directory: string): string {
	return directory.replace(/^\d{14}_/, "");
}

export function alignModels(lines: readonly string[]): string[] {
	const out = [...lines];
	for (let open = 0; open < out.length; open++) {
		if (!/^model \w+ \{$/.test(out[open] as string)) continue;
		let close = open + 1;
		while (close < out.length && out[close] !== "}") close++;
		const fields = out
			.slice(open + 1, close)
			.map((line) => /^ {2}([A-Za-z_]\w*)\s+(\S+)(?:\s+(.+))?$/.exec(line));
		const rows = fields.filter((field) => field !== null);
		const nameWidth = Math.max(...rows.map((row) => (row[1] as string).length));
		const typeWidth = Math.max(...rows.map((row) => (row[2] as string).length));
		fields.forEach((field, at) => {
			if (field === null) return;
			const [, name, type, attributes = ""] = field;
			out[open + 1 + at] =
				`  ${(name as string).padEnd(nameWidth)} ${(type as string).padEnd(typeWidth)} ${attributes}`.trimEnd();
		});
		open = close;
	}
	return out;
}
