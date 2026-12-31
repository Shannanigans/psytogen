import { Schema } from "effect";
import { expect, test } from "vitest";
import { marksByKind } from "./people.js";
import { emptied, marksOf, person, personal } from "./personal.js";
import { FactUnreadable, markedKinds, peopleOf } from "./store.js";

const { Array: List, Literal, NullOr, Struct, Union, optional } = Schema;
const Text = Schema.String;

const Placed = Struct({
	type: Literal("Placed"),
	by: optional(person(Text)),
	note: personal(NullOr(Text)),
	constructor: optional(personal(Text)),
	gifts: List(
		Struct({ to: optional(person(Text)), card: personal(List(Text)) }),
	),
	count: Schema.Int,
});
const Said = Struct({ type: Literal("Said"), text: personal(Text) });
const Fact = Union([
	Placed,
	Said,
	Struct({ type: Literal("Shipped"), at: Text }),
]);
const marks = marksOf(Fact);
const kinds = marksByKind(marks);

interface Given {
	readonly type: string;
	readonly [field: string]: unknown;
}

const placed = { type: "Placed", count: 1, note: null, gifts: [] } as const;

test.each<
	readonly [
		what: string,
		fact: Given,
		people: Readonly<Record<string, boolean>>,
	]
>([
	["named, nothing of theirs there", { ...placed, by: "ada" }, { ada: false }],
	["an empty text holds nothing", { type: "Said", text: "" }, {}],
	["text nobody is named for", { type: "Said", text: "hi" }, { "": true }],
	["an empty id names nobody", { ...placed, by: "", note: "x" }, { "": true }],
	[
		"each in a list the nearest named, else the one around it",
		{
			...placed,
			by: "ada",
			gifts: [
				{ to: "bob", card: ["x"] },
				{ to: "eve", card: [] },
				{ card: ["y"] },
			],
		},
		{ ada: true, bob: true, eve: false },
	],
])("whose data a fact holds: %s, and none once emptied", (_, fact, people) => {
	const read = kinds.get(fact.type);
	expect(Object.fromEntries(read?.peopleIn(fact) ?? [])).toEqual(people);
	const gone =
		read?.peopleIn(emptied(Fact, fact as unknown as typeof Fact.Encoded)) ??
		new Map();
	expect([...gone.values()]).not.toContain(true);
});

test("a kind with no mark is not read; a mark moved in a schema leaves its text as it was, one more changes it", () => {
	expect([...kinds.keys()]).toEqual(["Placed", "Said"]);
	const text = (fields: Schema.Struct.Fields) =>
		marksByKind(
			marksOf(Union([Struct({ type: Literal("K"), ...fields })])),
		).get("K")?.text;
	const [by, a, b] = [person(Text), personal(Text), personal(Text)];
	expect(text({ by, a, b })).toBe(text({ b, a, by }));
	expect(text({ by, a })).not.toBe(text({ by, a, b }));
});

test("an older fact is read as its kind's current version, one that cannot be is named, and two modules marking a kind are refused", () => {
	const old = {
		entityId: "Talk:1",
		seq: 1,
		kind: "Said",
		payload: { type: "Said", words: "hi" },
		version: 1,
	};
	const facts = {
		Fact,
		marks,
		versions: { Said: 2 },
		upcast: {
			"Said@1": ({ words }: { readonly words: string }) => ({
				type: "Said",
				text: words,
			}),
		},
	};
	expect(peopleOf(markedKinds([facts]), [old])).toEqual(
		new Map([["Talk:1", new Map([["", true]])]]),
	);
	expect(() =>
		peopleOf(markedKinds([{ ...facts, upcast: {} }]), [old]),
	).toThrow(FactUnreadable);
	expect(() => markedKinds([facts, facts])).toThrow(
		"two modules mark facts of kind Placed",
	);
});
