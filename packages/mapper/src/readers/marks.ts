import type { ObjectExpression } from "oxc-parser";
import {
	type FieldMark,
	type FieldMarks,
	peopleOf,
	WHOLE,
	type Whose,
} from "../marks.js";
import { localBinding } from "./origin.js";
import type { SchemaModel, UnreadText } from "./prisma.js";
import {
	importCandidates,
	importedFile,
	type ParseFile,
	relativeImport,
} from "./shapes.js";
import {
	type AnyNode,
	asCall,
	asObject,
	constsOf,
	identifierName,
	isNode,
	keyName,
	parseText,
	type Source,
	staticMember,
	unwrap,
} from "./syntax.js";
import { firstLineOf } from "./walk.js";

const PACKAGE = "@psytogen/flow/personal";
const MARKS: ReadonlySet<string> = new Set(["person", "personal"]);
const KEPT_AT: ReadonlySet<string> = new Set(["optional", "NullOr"]);

function importsOf(source: Source, specifier: string): Map<string, string> {
	const names = new Map<string, string>();
	for (const statement of source.program.body) {
		if (
			statement.type !== "ImportDeclaration" ||
			statement.importKind === "type" ||
			statement.source.value !== specifier
		)
			continue;
		for (const s of statement.specifiers) {
			if (s.type !== "ImportSpecifier") names.set(s.local.name, WHOLE);
			else if (s.importKind !== "type")
				names.set(s.local.name, identifierName(s.imported) ?? "");
		}
	}
	return names;
}

function usesIn(
	node: unknown,
	found: (name: AnyNode, holder: AnyNode) => void,
	holder?: AnyNode,
): void {
	if (Array.isArray(node)) {
		for (const each of node) usesIn(each, found, holder);
		return;
	}
	if (!isNode(node) || node.type === "ImportDeclaration") return;
	if (node.type === "Identifier") {
		found(node, holder ?? node);
		return;
	}
	const holds =
		node.type === "Property" ||
		node.type === "VariableDeclarator" ||
		node.type.endsWith("Statement");
	for (const [key, value] of Object.entries(node)) {
		const named =
			(key === "key" || key === "property") &&
			(node as unknown as { computed?: boolean }).computed !== true;
		if (key !== "parent" && !named) usesIn(value, found, holds ? node : holder);
	}
}

export class MarkReader {
	readonly #names: ReadonlyMap<string, string>;
	readonly #effect: ReadonlyMap<string, string>;
	readonly #taken = new Map<AnyNode, AnyNode>();
	readonly #unread = new Set<AnyNode>();
	readonly #firsts = new Set<AnyNode>();
	#person = false;

	constructor(
		readonly source: Source,
		readonly known: (file: string) => boolean,
		readonly parseFile: ParseFile,
	) {
		this.#names = importsOf(source, PACKAGE);
		this.#effect = importsOf(source, "effect");
	}

	read(node: unknown, whose: Whose, holder?: AnyNode): FieldMarks | undefined {
		const marks: [string, FieldMark][] = [];
		this.#read(node, "", whose, marks, holder);
		return marks.length === 0 ? undefined : Object.fromEntries(marks);
	}

	get plain(): Source {
		let text = this.source.text;
		const blank = (start: number, end: number) => {
			text = `${text.slice(0, start)}${" ".repeat(end - start)}${text.slice(end)}`;
		};
		for (const [call, held] of this.#taken) {
			blank(call.start, held.start);
			blank(held.end, call.end);
		}
		return { ...this.source, text };
	}

	get unread(): UnreadText[] {
		const left = new Set(this.#unread);
		const taken = new Set(
			[...this.#taken.keys()].map((call) => calleeOf(call)),
		);
		usesIn(this.source.program, (name, holder) => {
			if (this.#isMark(name) && !taken.has(name)) left.add(holder);
		});
		const nobodys = this.#person || left.size > 0 ? [] : this.#firsts;
		return [...left, ...nobodys].map((at) => ({
			file: this.source.file,
			text: firstLineOf(this.source, at),
			form: "mark",
		}));
	}

	row(): { name?: string; struct?: unknown; given: AnyNode } | undefined {
		const consts = constsOf(this.source);
		const call = asCall(consts.get("marks"));
		if (
			call === undefined ||
			this.#names.get(identifierName(call.callee) ?? "") !== "marksOf"
		)
			return undefined;
		const [given] = call.arguments;
		if (!isNode(given)) return undefined;
		const name = identifierName(given);
		return name === undefined
			? { given }
			: { name, struct: consts.get(name), given };
	}

	#isMark(name: AnyNode): boolean {
		const local = identifierName(name) ?? "";
		const imported = this.#names.get(local);
		return (
			imported !== undefined &&
			(imported === WHOLE || MARKS.has(imported)) &&
			localBinding(this.source, local, name) === undefined
		);
	}

	#markOf(
		node: unknown,
	): { mark: "person" | "personal"; call: AnyNode; held: AnyNode } | undefined {
		const call = asCall(node);
		const callee = call && unwrap(call.callee);
		const [held, ...more] = call?.arguments ?? [];
		if (!isNode(callee) || !isNode(held) || more.length > 0) return undefined;
		const mark = this.#names.get(identifierName(callee) ?? "");
		return (mark === "person" || mark === "personal") && this.#isMark(callee)
			? { mark, call: call as unknown as AnyNode, held }
			: undefined;
	}

	#schema(node: unknown): { method: string; given: unknown } | undefined {
		const call = asCall(node);
		const callee = staticMember(call && unwrap(call.callee));
		return call?.arguments.length === 1 &&
			this.#effect.get(identifierName(callee?.object) ?? "") === "Schema"
			? {
					method: identifierName(callee?.property) ?? "",
					given: call.arguments[0],
				}
			: undefined;
	}

	#read(
		node: unknown,
		at: string,
		whose: Whose,
		marks: [string, FieldMark][],
		holder?: AnyNode,
	): void {
		const mark = this.#markOf(node);
		const schema = this.#schema(node);
		const struct =
			schema?.method === "Struct" ? asObject(schema.given) : undefined;
		if (mark !== undefined) {
			const first = "of" in whose && whose.of === "first-named";
			if (at === "" && (first || mark.mark === "person")) return;
			if (mark.mark === "person" && at.endsWith("[]")) return;
			this.#taken.set(mark.call, mark.held);
			if (mark.mark === "person") this.#person = true;
			else if (first && holder !== undefined) this.#firsts.add(holder);
			marks.push([
				at === "" ? WHOLE : at,
				mark.mark === "person"
					? { mark: mark.mark }
					: { mark: mark.mark, whose },
			]);
		} else if (schema !== undefined && KEPT_AT.has(schema.method)) {
			this.#read(schema.given, at, whose, marks, holder);
		} else if (schema?.method === "Array") {
			this.#read(schema.given, `${at}[]`, whose, marks, holder);
		} else if (struct !== undefined) {
			this.#fields(struct, at, whose, marks);
		} else if (holder !== undefined && this.#holds(node, new Set(), false)) {
			this.#unread.add(holder);
		}
	}

	#fields(
		struct: ObjectExpression,
		at: string,
		whose: Whose,
		marks: [string, FieldMark][],
	): void {
		const fields = struct.properties.flatMap((p) => {
			const name = p.type === "Property" ? keyName(p) : undefined;
			if (p.type === "Property" && name !== undefined)
				return [{ at: at === "" ? name : `${at}.${name}`, value: p.value, p }];
			if (this.#holds(p, new Set(), false))
				this.#unread.add(p as unknown as AnyNode);
			return [];
		});
		const [named, ...others] = fields.filter((f) => this.#namesPerson(f.value));
		for (const f of fields) {
			if (others.includes(f)) continue;
			this.#read(
				f.value,
				f.at,
				named === undefined ? whose : { named: named.at },
				marks,
				f.p as unknown as AnyNode,
			);
		}
	}

	#namesPerson(node: unknown): boolean {
		const schema = this.#schema(node);
		return schema !== undefined && KEPT_AT.has(schema.method)
			? this.#namesPerson(schema.given)
			: this.#markOf(node)?.mark === "person";
	}

	#holds(node: unknown, seen: Set<string>, own: boolean): boolean {
		const declared = declaredIn(this.source);
		let holds = false;
		usesIn(node, (name) => {
			const local = identifierName(name) ?? "";
			const key = `${this.source.file}\u0000${local}`;
			if (holds || seen.has(key)) return;
			seen.add(key);
			if (own && this.#isMark(name)) holds = true;
			else if (declared.has(local))
				holds = this.#holds(declared.get(local), seen, own);
			else {
				const file = importedFile(this.source, local, this.known);
				const from = relativeImport(this.source, local, this.known);
				if (file !== undefined)
					holds = this.#at(file).#exports(from?.name ?? WHOLE, seen);
			}
		});
		return holds;
	}

	#at(file: string): MarkReader {
		return new MarkReader(this.parseFile(file), this.known, this.parseFile);
	}

	#exports(name: string, seen: Set<string>): boolean {
		const key = `${this.source.file}\u0000export ${name}`;
		if (seen.has(key)) return false;
		seen.add(key);
		const from = (specifier: string, as: string): boolean => {
			if (specifier === PACKAGE) return as === WHOLE || MARKS.has(as);
			const file = specifier.startsWith(".")
				? importCandidates(this.source.file, specifier).find(this.known)
				: undefined;
			return file !== undefined && this.#at(file).#exports(as, seen);
		};
		return this.source.program.body.some((s) => {
			if (s.type === "ExportAllDeclaration") return from(s.source.value, name);
			if (s.type !== "ExportNamedDeclaration") {
				return (
					name === WHOLE &&
					s.type !== "ImportDeclaration" &&
					this.#holds(s, seen, true)
				);
			}
			if (s.declaration) {
				const given = declaredIn(this.source).get(name);
				return this.#holds(name === WHOLE ? s.declaration : given, seen, true);
			}
			return s.specifiers.some((each) => {
				if (name !== WHOLE && identifierName(each.exported) !== name)
					return false;
				return s.source
					? from(s.source.value, identifierName(each.local) ?? "")
					: this.#holds(each.local, seen, true);
			});
		});
	}
}

function declaredIn(source: Source): Map<string, unknown> {
	const declared = constsOf(source);
	for (const s of source.program.body) {
		const d = s.type === "ExportNamedDeclaration" ? s.declaration : s;
		if (d?.type === "FunctionDeclaration" && d.id)
			declared.set(d.id.name, d.body);
	}
	return declared;
}

const calleeOf = (call: AnyNode): unknown => {
	const callee = asCall(call)?.callee;
	return callee && unwrap(callee);
};

function rowMarks(
	reader: MarkReader,
	isModel: (name: string) => boolean,
): { model?: string; marks?: FieldMarks | undefined } {
	const row = reader.row();
	if (row === undefined) return {};
	const model =
		row.name !== undefined && isModel(row.name) ? row.name : undefined;
	const struct = (model === undefined ? undefined : row.struct) ?? row.given;
	const marks = reader.read(struct, { of: "first-named" }, struct as AnyNode);
	return model === undefined ? {} : { model, marks };
}

export function tablePeople(
	file: string,
	text: string,
	isModel: (name: string) => boolean,
): { model: string; people?: string[] } | undefined {
	const parseFile: ParseFile = (each) =>
		parseText(each, each === file ? text : "");
	const reader = new MarkReader(
		parseFile(file),
		(each) => each === file,
		parseFile,
	);
	const { model, marks } = rowMarks(reader, isModel);
	if (model === undefined) return undefined;
	return reader.unread.length > 0
		? { model }
		: { model, people: peopleOf(marks) };
}

export function readTableMarks(
	files: readonly string[],
	models: readonly SchemaModel[],
	known: (file: string) => boolean,
	parseFile: ParseFile,
	unresolved: UnreadText[],
): SchemaModel[] {
	const read = new Map<string, FieldMarks>();
	for (const file of files) {
		const reader = new MarkReader(parseFile(file), known, parseFile);
		const { model, marks } = rowMarks(reader, (name) =>
			models.some((m) => m.model === name),
		);
		if (model !== undefined && marks !== undefined) read.set(model, marks);
		unresolved.push(...reader.unread);
	}
	return models.map((m) => {
		const marks = read.get(m.model);
		return marks === undefined ? m : { ...m, marks };
	});
}
