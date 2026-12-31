import { Schema } from "effect";
import { describe, expect, expectTypeOf, test } from "vitest";
import { emptied, marksOf, person, personal } from "./personal.js";

const { Array: List, Literal, NullOr, Struct, Union, optional } = Schema;
const Text = Schema.String;
const who = person(Text);
const said = Struct({ by: optional(who), text: personal(Text) });

type Row = readonly [
	form: string,
	schema: Schema.Decoder<unknown>,
	marks: ReadonlyArray<string>,
	value: unknown,
	left: unknown,
];

const read: ReadonlyArray<Row> = [
	["no mark", Struct({ a: Text }), [], { a: "x" }, { a: "x" }],
	[
		"each empty value, a field left out and a null staying so",
		Struct({
			who: optional(who),
			text: personal(Text),
			list: personal(List(Struct({ vector: Schema.NonEmptyString }))),
			json: personal(Schema.Json),
			age: optional(personal(NullOr(Schema.Int))),
			note: optional(personal(Text)),
			nick: NullOr(personal(Text)),
			kept: Schema.Int,
		}),
		[
			"who",
			"text < who",
			"list < who",
			"json < who",
			"age < who",
			"note < who",
			"nick < who",
		],
		{
			who: "ada",
			text: "x",
			list: [{ vector: "x" }],
			json: { a: 1 },
			age: 40,
			nick: null,
			kept: 1,
		},
		{
			who: "ada",
			text: "",
			list: [],
			json: null,
			age: null,
			nick: null,
			kept: 1,
		},
	],
	[
		"a nested field under the nearest person around it",
		Struct({
			who,
			calls: List(Struct({ tool: Text, input: personal(Schema.Json) })),
			said: optional(List(said)),
		}),
		["who", "calls[].input < who", "said[].by", "said[].text < said[].by"],
		{
			who: "ada",
			calls: [{ tool: "t", input: 1 }],
			said: [{ by: "bob", text: "y" }, { text: "x" }],
		},
		{
			who: "ada",
			calls: [{ tool: "t", input: null }],
			said: [{ by: "bob", text: "" }, { text: "" }],
		},
	],
	[
		"a module's facts, one naming whose another's is",
		Union([
			Struct({ type: Literal("Opened"), who }),
			Struct({ type: Literal("Said"), text: personal(Text) }),
			Struct({ type: Literal("Closed"), text: Text }),
		]),
		["Opened.who", "Said.text < its stream"],
		{ type: "Said", text: "x" },
		{ type: "Said", text: "" },
	],
];

const Tree: Schema.Decoder<unknown> = Struct({
	who,
	under: List(Schema.suspend(() => Tree)),
});
class Made extends Schema.Class<Made>("Made")({ who }) {}
const UNREAD = "next: mark it whole";

const refused: ReadonlyArray<
	readonly [form: string, make: () => unknown, says: string]
> = [
	["a number", () => personal(Schema.Int), "personal(Schema.NullOr(…))"],
	[
		"a text never empty, as a vector's is",
		() => personal(Schema.NonEmptyString),
		"personal(Schema.NullOr(…))",
	],
	["a person who is no text", () => person(Schema.Int), "marks a text"],
	["a field marked twice", () => person(personal(Text)), "marked already"],
	[
		"a check added after the mark",
		() =>
			marksOf(Struct({ who, a: personal(Text).check(Schema.isMinLength(1)) })),
		"a: personal, and none",
	],
	[
		"nobody named",
		() => marksOf(Struct({ a: personal(Text) })),
		"a: personal, and no field says whose",
	],
	[
		"two people in a struct, nothing personal in it",
		() => marksOf(Struct({ from: who, to: optional(who) })),
		"names two people, from and to",
	],
	...["a.b", "a[]"].map(
		(name) =>
			[
				`a mark at or under a name like ${name}`,
				() => marksOf(Struct({ who, [name]: List(said) })),
				`${name}: holds a mark, and the name`,
			] as const,
	),
	["people in a list", () => marksOf(Struct({ all: List(who) })), "all[]: "],
	[
		"a mark in a mark",
		() => marksOf(Struct({ who, a: personal(List(said)) })),
		"a: is marked and holds a mark",
	],
	["the fact itself", () => marksOf(personal(Text)), "never on the fact"],
	[
		"facts no type tells apart",
		() => marksOf(Union([Struct({ who }), Struct({ a: Text })])),
		"no literal `type`",
	],
	[
		"a union in a field",
		() => marksOf(Struct({ who, a: Union([Text, said]) })),
		UNREAD,
	],
	[
		"a check over a mark",
		() => marksOf(Struct({ who, a: List(said).check(Schema.isMinLength(1)) })),
		UNREAD,
	],
	[
		"a record",
		() => marksOf(Struct({ who, a: Schema.Record(Text, personal(Text)) })),
		UNREAD,
	],
	[
		"a tuple",
		() => marksOf(Struct({ who, a: Schema.Tuple([personal(Text)]) })),
		UNREAD,
	],
	["a class", () => marksOf(Struct({ a: Made })), UNREAD],
	["a recursive schema", () => marksOf(Tree), UNREAD],
];

describe("the marks of a fact's schema", () => {
	test.each(read)("%s", (_, schema, marks, value, left) => {
		expect(
			marksOf(schema).map((each) =>
				each.mark === "person"
					? each.at
					: `${each.at} < ${each.whose ?? "its stream"}`,
			),
		).toEqual(marks);
		const before = structuredClone(value);
		const gone = emptied(schema, value);
		expect(gone).toEqual(left);
		expect(value).toEqual(before);
		Schema.decodeUnknownSync(schema)(gone);
		expect(emptied(schema, gone)).toEqual(gone);
	});

	test.each(refused)("%s is refused", (_, make, says) => {
		expect(make).toThrow(says);
	});

	test("one person's fields alone, an unnamed one asked as undefined", () => {
		const Order = Struct({ who, note: personal(Text), said: List(said) });
		const value = {
			who: "ada",
			note: "x",
			said: [{ by: "bob", text: "y" }, { text: "x" }],
		};
		expect(emptied(Order, value, (each) => each === "ada")).toEqual({
			who: "ada",
			note: "",
			said: [{ by: "bob", text: "y" }, { text: "" }],
		});
		const Facts = Union([
			Struct({ type: Literal("Opened"), who }),
			Struct({ type: Literal("Said"), text: personal(Text) }),
		]);
		const asked: unknown[] = [];
		emptied(Facts, { type: "Said", text: "x" }, (each) => asked.push(each) > 0);
		emptied(Order, { who: "", note: "x", said: [] }, (each) => {
			asked.push(each);
			return true;
		});
		expect(asked).toEqual([undefined, undefined]);
	});

	test("a person named as a party is asked by the bare id, any other party as written", () => {
		const Said = Struct({ who, text: personal(Text) });
		const asked = ["ada", "user:ada", "agent:ada", "user:"].map((named) => {
			const people: Array<string | undefined> = [];
			emptied(Said, { who: named, text: "x" }, (each) => {
				people.push(each);
				return false;
			});
			return people;
		});
		expect(asked).toEqual([["ada"], ["ada"], ["agent:ada"], ["user:"]]);
	});

	test("a marked schema's types, read and recorded, are the schema's own", () => {
		const Plain = Struct({
			who: Text,
			at: NullOr(Schema.DateFromString),
			a: optional(Text),
		});
		const Marked = Struct({
			who,
			at: personal(NullOr(Schema.DateFromString)),
			a: optional(personal(Text)),
		});
		expectTypeOf<typeof Marked>().toEqualTypeOf<typeof Plain>();
		expectTypeOf(Marked.Type).toEqualTypeOf(Plain.Type);
		expectTypeOf(Marked.Encoded).toEqualTypeOf(Plain.Encoded);
	});
});
