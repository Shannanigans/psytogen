import { Result, Schema, SchemaAST } from "effect";
import { isEmpty, personIdOf } from "./people.js";

const MARK = "psytogen/mark";
type Marked = "person" | "personal";
type Marking = Schema.Decoder<unknown>;

/** Effect annotates a schema's last check where it has one, and the schema itself where it has none. */
const marksOn = (ast: SchemaAST.AST): ReadonlySet<Marked> =>
	new Set(
		[ast, ...(ast.checks ?? [])]
			.map((each) => each.annotations?.[MARK] as Marked | undefined)
			.filter((mark) => mark !== undefined),
	);

const EMPTIES: ReadonlyArray<() => unknown> = [() => null, () => "", () => []];

const emptyOf = (ast: SchemaAST.AST): (() => unknown) | undefined => {
	const decode = Schema.decodeUnknownResult(Schema.make<Marking>(ast));
	return EMPTIES.find((empty) => Result.isSuccess(decode(empty())));
};

const isNothing = (ast: SchemaAST.AST): boolean =>
	SchemaAST.isNull(ast) || SchemaAST.isUndefined(ast);

const isText = (ast: SchemaAST.AST): boolean =>
	SchemaAST.isUnion(ast)
		? ast.types.every((each) => isNothing(each) || isText(each))
		: SchemaAST.isString(ast) && ast.encoding === undefined;

const refuse = (at: string, what: string): never => {
	throw new Error(`${at === "" ? "the schema" : at}: ${what}`);
};

const NO_EMPTY =
	"personal, and none of null, an empty text and an empty list decodes, so a fact without it could not be read; next: personal(Schema.NullOr(…))";

const mark = <S extends Marking>(schema: S, as: Marked): S =>
	marksOn(schema.ast).size > 0
		? refuse(as, "the schema is marked already; next: mark it once")
		: (schema.annotate({ [MARK]: as }) as unknown as S);

export const personal = <S extends Marking>(schema: S): S =>
	emptyOf(schema.ast) === undefined
		? refuse("", NO_EMPTY)
		: mark(schema, "personal");

export const person = <S extends Marking>(schema: S): S =>
	isText(schema.ast)
		? mark(schema, "person")
		: refuse("", "person marks a text, the id of one person");

export type Mark =
	| { readonly mark: "person"; readonly at: string }
	| {
			readonly mark: "personal";
			readonly at: string;
			readonly whose: string | undefined;
	  };

export interface Asked {
	readonly at: string;
	readonly value: unknown;
	readonly whose?: string | undefined;
}

export type Takes = (person: string | undefined, asked: Asked) => boolean;

interface Read {
	readonly marks: ReadonlyArray<Mark>;
	readonly emptied: (
		value: unknown,
		whose: string | undefined,
		takes: Takes,
	) => unknown;
}

const below = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.AST> => [
	...(ast.encoding ?? []).map((link) => link.to),
	...(SchemaAST.isArrays(ast) ? [...ast.elements, ...ast.rest] : []),
	...(SchemaAST.isObjects(ast)
		? [
				...ast.propertySignatures.map((each) => each.type),
				...ast.indexSignatures.flatMap((each) => [each.parameter, each.type]),
			]
		: []),
	...(SchemaAST.isUnion(ast) ? ast.types : []),
	...(SchemaAST.isSuspend(ast) ? [ast.thunk()] : []),
	...(SchemaAST.isDeclaration(ast) ? ast.typeParameters : []),
];

const holdsMark = (
	ast: SchemaAST.AST,
	seen: Set<SchemaAST.AST> = new Set(),
): boolean => {
	if (seen.has(ast)) return false;
	seen.add(ast);
	return below(ast).some(
		(each) => marksOn(each).size > 0 || holdsMark(each, seen),
	);
};

const under = (at: string, name: string): string => {
	const path = at === "" ? name : `${at}.${name}`;
	return /[.[]/.test(name)
		? refuse(
				path,
				`holds a mark, and the name ${name} holds "." or "[", which its path could not tell from a step; next: rename it, or mark the struct around it whole`,
			)
		: path;
};

const held = (ast: SchemaAST.AST): SchemaAST.AST => {
	if (!SchemaAST.isUnion(ast) || marksOn(ast).size > 0) return ast;
	const [only, ...others] = ast.types.filter((each) => !isNothing(each));
	return only === undefined || others.length > 0 || ast.checks !== undefined
		? ast
		: held(only);
};

const read = (
	outer: SchemaAST.AST,
	at: string,
	whose: string | undefined,
): Read | undefined => {
	const ast = held(outer);
	const [as, another] = marksOn(ast);
	if (as !== undefined) {
		if (another !== undefined || holdsMark(ast)) {
			refuse(at, "is marked and holds a mark; next: mark the outermost alone");
		}
		if (as === "person") {
			return { marks: [{ mark: as, at }], emptied: (value) => value };
		}
		const empty = emptyOf(ast) ?? refuse(at, NO_EMPTY);
		return {
			marks: [{ mark: as, at, whose }],
			emptied: (value, owner, takes) =>
				value === null ||
				value === undefined ||
				isEmpty(value) ||
				!takes(owner, { at, value, whose })
					? value
					: empty(),
		};
	}
	if (!holdsMark(ast)) return undefined;
	if (ast.encoding === undefined && ast.checks === undefined) {
		if (SchemaAST.isArrays(ast)) return readList(ast, at, whose);
		if (SchemaAST.isObjects(ast) && ast.indexSignatures.length === 0) {
			return readStruct(ast, at, whose);
		}
	}
	return refuse(
		at,
		"holds a mark, and is no plain struct or list (a union, a record, a tuple, a class, a recursive schema, one with a check or a transformation); next: mark it whole",
	);
};

const readList = (
	ast: SchemaAST.Arrays,
	at: string,
	whose: string | undefined,
): Read | undefined => {
	const [item] = ast.rest;
	if (ast.elements.length > 0 || ast.rest.length !== 1 || item === undefined) {
		return refuse(at, "holds a mark in a tuple; next: mark it whole");
	}
	if (marksOn(held(item)).has("person")) {
		refuse(`${at}[]`, "person marks a field of a struct, not an item");
	}
	const each = read(item, `${at}[]`, whose);
	return (
		each && {
			marks: each.marks,
			emptied: (value, owner, takes) =>
				Array.isArray(value)
					? value.map((one) => each.emptied(one, owner, takes))
					: value,
		}
	);
};

const readStruct = (
	ast: SchemaAST.Objects,
	at: string,
	whose: string | undefined,
): Read => {
	const [named, another] = ast.propertySignatures
		.filter(({ type }) => marksOn(held(type)).has("person"))
		.map(({ name }) => String(name));
	if (another !== undefined) {
		refuse(
			at,
			`names two people, ${named} and ${another}; next: give each a struct of its own`,
		);
	}
	const own = named === undefined ? whose : under(at, named);
	const fields = ast.propertySignatures.flatMap(({ name, type }) => {
		if (marksOn(type).size === 0 && !holdsMark(type)) return [];
		const field = read(type, under(at, String(name)), own);
		return field ? [[String(name), field] as const] : [];
	});
	return {
		marks: fields.flatMap(([, field]) => field.marks),
		emptied: (value, owner, takes) => {
			if (value === null || value === undefined) return value;
			const made = { ...(value as Record<string, unknown>) };
			const id = named === undefined ? undefined : made[named];
			const nearest =
				typeof id === "string" && id !== "" ? personIdOf(id) : owner;
			for (const [name, field] of fields) {
				if (Object.hasOwn(made, name)) {
					made[name] = field.emptied(made[name], nearest, takes);
				}
			}
			return made;
		},
	};
};

const kindOf = (ast: SchemaAST.AST): string | undefined => {
	if (!SchemaAST.isObjects(ast)) return undefined;
	const type = ast.propertySignatures.find(({ name }) => name === "type")?.type;
	return type !== undefined &&
		SchemaAST.isLiteral(type) &&
		typeof type.literal === "string"
		? type.literal
		: undefined;
};

const readFacts = (ast: SchemaAST.Union): Read => {
	const kinds = new Map<string, Read | undefined>();
	for (const member of ast.types) {
		const kind = kindOf(member);
		if (kind === undefined || kinds.has(kind)) {
			return refuse(
				"",
				"holds a mark in a union whose members no literal `type` tells apart; next: give each its own",
			);
		}
		const at = holdsMark(member) ? under("", kind) : kind;
		kinds.set(kind, read(member, at, undefined));
	}
	return {
		marks: [...kinds.values()].flatMap((fact) => fact?.marks ?? []),
		emptied: (value, owner, takes) => {
			const fact = kinds.get((value as { readonly type: string }).type);
			return fact === undefined ? value : fact.emptied(value, owner, takes);
		},
	};
};

const NO_MARKS: Read = { marks: [], emptied: (value) => value };
const known = new WeakMap<SchemaAST.AST, Read>();

export type OwnedMarks = Read;

const owned = new WeakMap<SchemaAST.AST, Read>();

export const ownedMarks = (schema: Marking | undefined): OwnedMarks => {
	if (schema === undefined) return NO_MARKS;
	const before = owned.get(schema.ast);
	if (before !== undefined) return before;
	const made = read(schema.ast, "", undefined) ?? NO_MARKS;
	owned.set(schema.ast, made);
	return made;
};

export const statedOf = (
	schema: Schema.Codec<unknown, unknown, never, never> | undefined,
	value: unknown,
): unknown => {
	if (value === null || value === undefined || value === "") return value;
	if (typeof value === "object" && Object.keys(value).length === 0) {
		return value;
	}
	if (schema === undefined) return null;
	const whole = Schema.decodeUnknownResult(schema, {
		onExcessProperty: "error",
	})(value);
	if (whole._tag === "Success") return value;
	const read = Schema.decodeUnknownResult(schema)(value);
	if (read._tag === "Failure") return null;
	const stated = Schema.encodeResult(schema)(read.success);
	return stated._tag === "Failure" ? null : stated.success;
};

const readWhole = (ast: SchemaAST.AST): Read => {
	const before = known.get(ast);
	if (before !== undefined) return before;
	if (marksOn(ast).size > 0) {
		refuse("", "a mark is on a field of a fact, never on the fact");
	}
	const made =
		(SchemaAST.isUnion(ast) && ast.checks === undefined && holdsMark(ast)
			? readFacts(ast)
			: read(ast, "", undefined)) ?? NO_MARKS;
	const [first] = made.marks.filter(
		(each) => each.mark === "personal" && each.whose === undefined,
	);
	if (first && !made.marks.some((each) => each.mark === "person")) {
		refuse(
			first.at,
			"personal, and no field says whose; next: mark the field holding the person's id, person(…), beside it or in another fact",
		);
	}
	known.set(ast, made);
	return made;
};

export const marksOf = (schema: Marking): ReadonlyArray<Mark> =>
	readWhole(schema.ast).marks;

export const emptied = <S extends Marking>(
	schema: S,
	value: S["Encoded"],
	takes: Takes = () => true,
): S["Encoded"] =>
	readWhole(schema.ast).emptied(value, undefined, takes) as S["Encoded"];
