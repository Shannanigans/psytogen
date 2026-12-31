import { existsSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import type {
	CallExpression,
	ObjectExpression,
	Program,
	StaticMemberExpression,
} from "oxc-parser";
import { PLACES, placeUnder } from "../layout.js";
import type { FieldMarks } from "../marks.js";
import type { Unlisted } from "../reading.js";
import { oneLine } from "../supply.js";
import { compareText, normalisePath } from "../tree.js";
import type { FactField } from "../vocabulary.js";
import { unlistedOf } from "./flows.js";
import { MarkReader } from "./marks.js";
import type { UnreadText } from "./prisma.js";
import {
	type AnyNode,
	asArray,
	asCall,
	asObject,
	identifierName,
	isNode,
	keyName,
	parse,
	parseText,
	type Source,
	staticMember,
	stringValue,
	unwrap,
} from "./syntax.js";
import type { ReaderUnit, UnitInput, UnitReading } from "./unit.js";

export type FactRead = {
	name: string;
	fields?: FactField[];
	marks?: FieldMarks;
};

export type FactsRead = {
	module: string;
	entity: string;
	file: string;
	facts: FactRead[];
	unlisted?: Unlisted;
};

const FACTS_FILE = PLACES.facts.path;

const NO_FACT = "facts.ts exports no const Fact";
const MEMBER_FORM = 'Schema.Struct({ type: Schema.Literal("<kind>"), … })';
const NOT_A_UNION = `Fact is not Schema.Union([${MEMBER_FORM}])`;
const MEMBER_UNREAD = `a member of Fact is not ${MEMBER_FORM}`;
const FIELD_FORM = "<name>: <type>";

function firstLine(source: Source, node: AnyNode): string {
	return (
		source.text.slice(node.start, node.end).split("\n")[0] ?? ""
	).trimEnd();
}

function isFile(root: string, path: string): boolean {
	const at = join(root, path);
	try {
		return existsSync(at) && statSync(at).isFile();
	} catch {
		return false;
	}
}

function importsSchema(program: Program): boolean {
	return program.body.some(
		(statement) =>
			statement.type === "ImportDeclaration" &&
			statement.source.value === "effect" &&
			statement.importKind !== "type" &&
			statement.specifiers.some(
				(s) =>
					s.type === "ImportSpecifier" &&
					s.importKind !== "type" &&
					identifierName(s.imported) === "Schema" &&
					s.local.name === "Schema",
			),
	);
}

function constantsOf(program: Program): {
	constants: Map<string, unknown>;
	fact: { declarator: AnyNode; init: unknown } | undefined;
} {
	const constants = new Map<string, unknown>();
	let fact: { declarator: AnyNode; init: unknown } | undefined;
	for (const statement of program.body) {
		const exported = statement.type === "ExportNamedDeclaration";
		const declaration = exported
			? statement.declaration
			: statement.type === "VariableDeclaration"
				? statement
				: undefined;
		if (declaration?.type !== "VariableDeclaration") continue;
		if (declaration.kind !== "const") continue;
		for (const d of declaration.declarations) {
			const name = identifierName(d.id);
			if (name === undefined) continue;
			constants.set(name, d.init);
			if (name === "Fact" && exported) {
				fact = { declarator: d as unknown as AnyNode, init: d.init };
			}
		}
	}
	return { constants, fact };
}

function schemaCall(node: unknown, method: string): CallExpression | undefined {
	const call = asCall(node);
	if (call === undefined || call.arguments.length !== 1) return undefined;
	const callee: StaticMemberExpression | undefined = staticMember(
		unwrap(call.callee),
	);
	return callee !== undefined &&
		identifierName(callee.object) === "Schema" &&
		identifierName(callee.property) === method
		? call
		: undefined;
}

function memberOf(
	element: unknown,
	constants: ReadonlyMap<string, unknown>,
): { kind: string; shape: ObjectExpression; schema: unknown } | undefined {
	const name = identifierName(element);
	const member = name === undefined ? element : constants.get(name);
	const shape: ObjectExpression | undefined = asObject(
		schemaCall(member, "Struct")?.arguments[0],
	);
	const keyed = (shape?.properties ?? []).filter(
		(p) => p.type === "Property" && keyName(p) === "type",
	);
	const only = keyed[0];
	if (shape === undefined || keyed.length !== 1 || only?.type !== "Property")
		return undefined;
	if (only.kind !== "init" || only.method) return undefined;
	const kind = stringValue(schemaCall(only.value, "Literal")?.arguments[0]);
	return kind === undefined ? undefined : { kind, shape, schema: member };
}

function fieldsOf(
	source: Source,
	kind: string,
	shape: ObjectExpression,
): { fields: FactField[] } | { unread: string } {
	const fields: FactField[] = [];
	for (const p of shape.properties) {
		if (p.type === "Property" && !p.computed && keyName(p) === "type") continue;
		const name = p.type === "Property" ? keyName(p) : undefined;
		if (
			p.type !== "Property" ||
			name === undefined ||
			p.kind !== "init" ||
			p.method ||
			p.shorthand
		) {
			return {
				unread: `a field of ${kind} is not ${FIELD_FORM}: ${firstLine(source, p as unknown as AnyNode)}`,
			};
		}
		const optional = schemaCall(p.value, "optional")?.arguments[0];
		const type = (optional ?? p.value) as unknown as AnyNode;
		fields.push({
			name,
			type: oneLine(source.text.slice(type.start, type.end)),
			...(optional === undefined ? {} : { optional: true as const }),
		});
	}
	return { fields };
}

function readFile(
	source: Source,
	marked: MarkReader,
):
	| { facts: FactRead[]; unread: string[]; marks: UnreadText[] }
	| { unread: string } {
	const { constants, fact } = constantsOf(source.program);
	if (fact === undefined) return { unread: NO_FACT };
	const members = importsSchema(source.program)
		? asArray(schemaCall(fact.init, "Union")?.arguments[0])
		: undefined;
	if (members === undefined) {
		return {
			unread: `${NOT_A_UNION}: ${firstLine(source, fact.declarator)}`,
		};
	}
	const read = new Map<string, FactRead>();
	const unread: string[] = [];
	for (const element of members.elements) {
		const member =
			isNode(element) && element.type !== "SpreadElement"
				? memberOf(element, constants)
				: undefined;
		if (member === undefined) {
			const at: AnyNode = isNode(element) ? element : members;
			return { unread: `${MEMBER_UNREAD}: ${firstLine(source, at)}` };
		}
		if (read.has(member.kind)) continue;
		const marks = marked.read(member.schema, { of: "first-named" });
		const fields = fieldsOf(marked.plain, member.kind, member.shape);
		if ("unread" in fields) unread.push(fields.unread);
		read.set(member.kind, {
			name: member.kind,
			...("fields" in fields ? { fields: fields.fields } : {}),
			...(marks === undefined ? {} : { marks }),
		});
	}
	return {
		facts: [...read.values()].sort((a, b) => compareText(a.name, b.name)),
		unread,
		marks: marked.unread,
	};
}

export function factKindsOf(file: string, text: string): string[] | undefined {
	let source: Source;
	try {
		source = parseText(file, text);
	} catch {
		return undefined;
	}
	const read = readFile(
		source,
		new MarkReader(
			source,
			() => false,
			() => source,
		),
	);
	return "facts" in read ? read.facts.map((f) => f.name) : undefined;
}

export function readFacts(input: UnitInput): UnitReading {
	const facts: FactsRead[] = [];
	const unresolved: UnreadText[] = [];
	const modules = [...input.manifest.modules].sort(
		(a, b) =>
			compareText(normalisePath(a.path), normalisePath(b.path)) ||
			compareText(a.name, b.name),
	);
	const unlistedIn = unlistedOf(
		input.options.server ??
			posix.join(input.service, placeUnder("source", "service")),
		(file) => parse(input.root, file),
		(file) => isFile(input.root, file),
	);
	for (const m of modules) {
		const dir = normalisePath(m.path);
		const file = dir === "" ? FACTS_FILE : `${dir}/${FACTS_FILE}`;
		if (!isFile(input.root, file)) continue;
		const [entity, ...more] = m.entities;
		if (entity === undefined || more.length > 0) {
			unresolved.push({
				file,
				text: `the facts are of no one entity: module ${m.name} declares ${m.entities.length}`,
			});
			continue;
		}
		const source = parse(input.root, file);
		const read = readFile(
			source,
			new MarkReader(
				source,
				(at) => isFile(input.root, at),
				(at) => parse(input.root, at),
			),
		);
		if (!("facts" in read)) {
			unresolved.push({ file, text: read.unread });
			continue;
		}
		for (const text of read.unread) unresolved.push({ file, text });
		unresolved.push(...read.marks);
		const unlisted = unlistedIn(file, dir, "facts");
		facts.push({
			module: m.name,
			entity: entity.name,
			file,
			facts: read.facts,
			...(unlisted === undefined ? {} : { unlisted }),
		});
	}
	unresolved.sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.text, b.text),
	);
	return {
		reading: {
			sightings: [],
			sessions: false,
			tables: [],
			pages: [],
			unresolved,
			writes: [],
			...(facts.length === 0 ? {} : { facts }),
		},
		scope: { clients: [] },
	};
}

export const facts: ReaderUnit = { name: "facts", read: readFacts };
