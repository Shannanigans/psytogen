import { expect, test } from "vitest";
import { mailboxOf } from "./address.ts";
import { type Command, decide } from "./decide.ts";
import { type Fact, marks } from "./facts.ts";
import { apply, initial } from "./state.ts";

const id = "0123456789abcdef0123456789abcdef";

const ask: Command = { type: "ask", id };
const confirm: Command = { type: "confirm", id };
const leave: Command = { type: "remove", id, why: "left" };
const lapse: Command = { type: "remove", id, why: "unconfirmed" };

const after = (...commands: Command[]): Fact[] => {
	const facts: Fact[] = [];
	for (const command of commands) {
		facts.push(...decide(facts.reduce(apply, initial), command));
	}
	return facts;
};

test.each([
	["confirmed once, and not again", [ask, confirm, confirm], 2],
	["never confirmed once it lapsed", [ask, lapse, confirm], 2],
	["never confirmed once it was taken off", [ask, leave, confirm], 2],
	["never lapsed once it was confirmed", [ask, confirm, lapse], 2],
	["taken off once it was confirmed", [ask, confirm, leave, leave], 3],
	["nothing before it was asked for", [confirm, leave, lapse], 0],
] as const)("an entry is %s", (_says, commands, facts) => {
	expect(after(...commands)).toHaveLength(facts);
});

test("no field of a fact is a person's, so none has to be erased", () => {
	expect(marks).toEqual([]);
});

test.each([
	["Ada@Example.com", "ada@example.com"],
	[" ada+news@example.com ", "ada@example.com"],
	["a.d.a+x@googlemail.com", "ada@gmail.com"],
	["a.da@example.com", "a.da@example.com"],
	["+ada@example.com", "+ada@example.com"],
])("%s is the mailbox %s", (typed, mailbox) => {
	expect(mailboxOf(typed)).toBe(mailbox);
});
