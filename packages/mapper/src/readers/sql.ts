import type { CallExpression, TaggedTemplateExpression } from "oxc-parser";
import type { SqlRead, TableWrite } from "../reading.js";
import { compareText } from "../tree.js";
import { localBinding, type StoreValues } from "./origin.js";
import { type CodeIndex, siteKey } from "./reach.js";
import type { Reading, Span } from "./shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	identifierName,
	propertyValue,
	RUNTIME,
	type Source,
	staticMember,
	stringValue,
	unwrap,
	walk,
} from "./syntax.js";
import { type FileBindings, fileBindings, firstLineOf } from "./walk.js";

export const STAGE_FORM = "stageStatement((sql) => sql`…`)";

export const QUERY_FORM = "query((sql) => sql`SELECT …`)";

const SEARCH = "nearestIn";

export const SEARCH_FORM =
	'a search names its two tables, nearestIn({ index: "<table>", chunk: "<table>" }, …)';

export function searchTables(
	source: Source,
	bindings: FileBindings | undefined,
	node: unknown,
): readonly [string, string] | "unread" | undefined {
	const call = asCall(node);
	if (call === undefined) return undefined;
	const callee = unwrap(call.callee);
	const member = staticMember(callee);
	if (member !== undefined) {
		const space = identifierName(member.object);
		const imported =
			space === undefined ? undefined : bindings?.imports.get(space);
		return space !== undefined &&
			imported?.form === "namespace" &&
			imported.specifier === RUNTIME &&
			identifierName(member.property) === SEARCH &&
			localBinding(source, space, member.object as Span) === undefined
			? "unread"
			: undefined;
	}
	const name = identifierName(callee);
	if (
		name === undefined ||
		localBinding(source, name, callee as Span) !== undefined
	) {
		return undefined;
	}
	const imported = bindings?.imports.get(name);
	if (
		imported === undefined ||
		imported.typeOnly ||
		imported.form !== "named" ||
		imported.specifier !== RUNTIME ||
		imported.name !== SEARCH
	) {
		return undefined;
	}
	const given = asObject(call.arguments[0]);
	const index = stringValue(
		given === undefined ? undefined : propertyValue(given, "index"),
	);
	const chunk = stringValue(
		given === undefined ? undefined : propertyValue(given, "chunk"),
	);
	return index === undefined || chunk === undefined ? "unread" : [index, chunk];
}

const SQL_WRITE =
	/^(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+("[^"]+"|[A-Za-z_][A-Za-z0-9_$]*)(?:\s*\.\s*("[^"]+"|[A-Za-z_][A-Za-z0-9_$]*))?(?=[\s(]|$)/i;

const SQL_RUNTIME_TABLE = /^(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s*$/i;

const SQL_UNREAD = /^(INSERT|UPDATE|DELETE|WITH|MERGE|TRUNCATE|COPY)\b/i;

const SQL_UPSERT = /ON\s+CONFLICT[\s\S]*?DO\s+UPDATE/i;

const SQL_MODIFYING =
	/\b(INSERT|(?<!\bFOR\s+(?:NO\s+KEY\s+)?)UPDATE|DELETE|MERGE|TRUNCATE|COPY)\b/i;

const SQL_NAME = '(?:"(?:[^"]|"")+"|[A-Za-z_][A-Za-z0-9_$]*)';

const SQL_SOURCE = new RegExp(
	String.raw`^(?:ONLY\s+)?(${SQL_NAME})(?:\s*\.\s*(${SQL_NAME}))?(\s*\()?`,
	"i",
);

const SQL_CTE = new RegExp(
	String.raw`(?:\bWITH(?:\s+RECURSIVE)?|,)\s*(${SQL_NAME})\s*(?:\([^)]*\)\s*)?AS\s*(?:NOT\s+MATERIALIZED\s*|MATERIALIZED\s*)?\(`,
	"gi",
);

const SQL_BLANKED =
	/"(?:[^"]|"")*"|\b[Ee]'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|\$([A-Za-z_]\w*)?\$[\s\S]*?\$\1\$|--[^\n]*|\/\*[\s\S]*?\*\//g;

const SQL_FROM_FUNCTION = /\b(EXTRACT|SUBSTRING|TRIM|OVERLAY)\s*$/i;

function sqlName(name: string): string {
	return name.startsWith('"')
		? name.slice(1, -1).replaceAll('""', '"')
		: name.toLowerCase();
}

function openParen(text: string): number {
	let depth = 0;
	for (let i = text.length - 1; i >= 0; i -= 1) {
		if (text[i] === ")") depth += 1;
		else if (text[i] === "(") {
			if (depth === 0) return i;
			depth -= 1;
		}
	}
	return -1;
}

function sqlReads(
	quasis: readonly string[],
	tables: ReadonlySet<string>,
): string[] | undefined {
	const text = quasis
		.join(" \u0000 ")
		.replace(SQL_BLANKED, (m) =>
			m.startsWith('"')
				? m
				: m.startsWith("--") || m.startsWith("/*")
					? " "
					: "''",
		);
	const first = text.trimStart();
	const isWith = /^WITH\b/i.test(first);
	if (!/^SELECT\b/i.test(first) && !(isWith && !SQL_MODIFYING.test(text))) {
		return undefined;
	}
	const ctes = new Set<string>();
	if (isWith) {
		for (const m of text.matchAll(SQL_CTE)) ctes.add(sqlName(m[1] as string));
	}
	const read = new Set<string>();
	for (const m of text.matchAll(/\b(FROM|JOIN)\s+/gi)) {
		const before = text.slice(0, m.index);
		if ((m[1] as string).toUpperCase() === "FROM") {
			if (/\bDISTINCT\s*$/i.test(before)) continue;
			const open = openParen(before);
			if (open >= 0 && SQL_FROM_FUNCTION.test(before.slice(0, open))) {
				continue;
			}
		}
		const source = SQL_SOURCE.exec(text.slice(m.index + m[0].length));
		if (source === null || source[3] !== undefined) continue;
		const name = sqlName((source[2] ?? source[1]) as string);
		if (ctes.has(name) || !tables.has(name)) continue;
		read.add(name);
	}
	return [...read].sort(compareText);
}

type Statement =
	| { table: string; op: TableWrite["op"] }
	| { reads: string[] }
	| "statement"
	| "table"
	| "unread"
	| undefined;

function statementOf(
	quasis: readonly string[],
	holes: number,
	tables: ReadonlySet<string>,
): Statement {
	const first = (quasis[0] ?? "").trimStart();
	if (first === "") return holes > 0 ? "unread" : undefined;
	const match = SQL_WRITE.exec(first);
	if (match === null) {
		const reads = sqlReads(quasis, tables);
		if (reads !== undefined) return { reads };
		if (holes > 0 && SQL_RUNTIME_TABLE.test(first)) return "unread";
		return SQL_UNREAD.test(first) ? "statement" : undefined;
	}
	const [, verb = "", schema = "", qualified] = match;
	const table = sqlName(qualified ?? schema);
	const another = qualified !== undefined && sqlName(schema) !== "public";
	if (another || !tables.has(table)) return "table";
	if (qualified !== undefined) return "statement";
	const keyword = verb.slice(0, 6).toUpperCase();
	const op: TableWrite["op"] =
		keyword === "INSERT"
			? SQL_UPSERT.test(quasis.join(" "))
				? "upsert"
				: "create"
			: keyword === "UPDATE"
				? "update"
				: "delete";
	return { table, op };
}

export function sqlStatement(
	tagged: TaggedTemplateExpression,
	tables: ReadonlySet<string>,
): Statement {
	return statementOf(
		tagged.quasi.quasis.map((q) => q.value.raw),
		tagged.quasi.expressions.length,
		tables,
	);
}

export class StatementReader {
	constructor(readonly values: StoreValues) {}

	tag(source: Source, tagged: TaggedTemplateExpression): boolean {
		const value = this.values.of(source, unwrap(tagged.tag));
		return value === "sql" || value === "stageStatement" || value === "query";
	}

	stagedTag(source: Source, node: unknown): boolean {
		return this.values.of(source, node) === "stageStatement";
	}

	handed(source: Source, node: unknown): boolean {
		const value = this.values.of(source, node);
		return value === "stageStatement" || value === "query";
	}
}

const STATEMENT_CALLS: readonly string[] = ["query", "execute", "unsafe"];

const RAW_CALLS: readonly string[] = [
	"$executeRaw",
	"$queryRaw",
	"$executeRawUnsafe",
	"$queryRawUnsafe",
];

const DELEGATE_CALLS: readonly string[] = [
	"aggregate",
	"count",
	"create",
	"createMany",
	"createManyAndReturn",
	"delete",
	"deleteMany",
	"findFirst",
	"findFirstOrThrow",
	"findMany",
	"findUnique",
	"findUniqueOrThrow",
	"groupBy",
	"update",
	"updateMany",
	"updateManyAndReturn",
	"upsert",
];

export function clientCall(
	node: AnyNode,
	delegates: ReadonlySet<string>,
): boolean {
	const target =
		node.type === "TaggedTemplateExpression"
			? (node as unknown as TaggedTemplateExpression).tag
			: node.type === "CallExpression"
				? (node as unknown as CallExpression).callee
				: undefined;
	const member = staticMember(unwrap(target));
	if (member === undefined) return false;
	if (RAW_CALLS.includes(member.property.name)) return true;
	if (
		node.type === "CallExpression" &&
		STATEMENT_CALLS.includes(member.property.name)
	) {
		return true;
	}
	const receiver = unwrap(member.object);
	const delegate =
		staticMember(receiver)?.property.name ?? identifierName(receiver);
	return (
		node.type === "CallExpression" &&
		delegate !== undefined &&
		delegates.has(delegate) &&
		DELEGATE_CALLS.includes(member.property.name)
	);
}

function unreadAt(
	reading: Reading,
	source: Source,
	node: AnyNode,
	line: Extract<Statement, string>,
): void {
	const text = firstLineOf(source, node);
	if (line === "unread") reading.unread(source, node);
	else reading.unresolved.push({ file: source.file, text, form: line });
}

export function readSqlWrites(
	index: CodeIndex,
	statements: StatementReader,
	tables: readonly string[],
	inline: ReadonlySet<string>,
	reading: Reading,
	reads: SqlRead[] = [],
): TableWrite[] {
	const declared = new Set(tables);
	const writes: TableWrite[] = [];
	for (const source of index.sources) {
		const file = source.file;
		let bindings: FileBindings | undefined;
		walk(source.program, (node) => {
			if (node.type === "CallExpression") {
				bindings ??= fileBindings(source);
				const searched = searchTables(source, bindings, node);
				if (searched === "unread") reading.unread(source, node, SEARCH_FORM);
				else if (searched !== undefined) {
					for (const table of searched) {
						if (declared.has(table)) reads.push({ table, file, handed: true });
					}
				}
				return;
			}
			if (node.type !== "TaggedTemplateExpression") return;
			const tagged = node as unknown as TaggedTemplateExpression;
			if (!statements.tag(source, tagged)) return;
			const statement = sqlStatement(tagged, declared);
			if (statement === undefined) return;
			if (typeof statement === "string") {
				unreadAt(reading, source, node, statement);
				return;
			}
			if ("reads" in statement) {
				const handed = statements.handed(source, unwrap(tagged.tag))
					? { handed: true as const }
					: {};
				for (const table of statement.reads)
					reads.push({ table, file, ...handed });
				return;
			}
			writes.push({
				...statement,
				file,
				...(inline.has(siteKey(file, tagged)) ? { inline: true } : {}),
				...(statements.stagedTag(source, unwrap(tagged.tag))
					? { staged: true as const }
					: {}),
			});
		});
	}
	return writes;
}

export function readsTable(
	tagged: TaggedTemplateExpression,
	tables: ReadonlySet<string>,
): boolean {
	const quasis = tagged.quasi.quasis.map((q) => q.value.raw);
	return (sqlReads(quasis, tables) ?? []).length > 0;
}

export function startsAsWrite(tagged: TaggedTemplateExpression): boolean {
	const quasis = tagged.quasi.quasis.map((q) => q.value.raw);
	const first = (quasis[0] ?? "").trimStart();
	if (first === "") return false;
	if (SQL_WRITE.test(first)) return true;
	if (sqlReads(quasis, new Set()) !== undefined) return false;
	return SQL_UNREAD.test(first);
}
