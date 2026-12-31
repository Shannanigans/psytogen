import type { Policy, PolicyVersion } from "@psytogen/runtime";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { type Command, decide } from "./decide.ts";
import { Fact } from "./facts.ts";
import { owedOf } from "./owed.ts";
import { apply, initial, type State } from "./state.ts";

const did = (state: State, ...commands: Command[]): State =>
	commands.reduce(
		(held, command) => decide(held, command).reduce(apply, held),
		state,
	);

const accept = (policy: string, version: number, day: string): Command => ({
	type: "accept",
	policy,
	version,
	hash: `hash ${version}`,
	at: `${day}T12:00:00.000Z`,
	person: "ada",
});

const withdraw = (policy: string, day: string): Command => ({
	type: "withdraw",
	policy,
	at: `${day}T12:00:00.000Z`,
	person: "ada",
});

const decline = (policy: string, version: number, day: string): Command => ({
	type: "decline",
	policy,
	version,
	hash: `hash ${version}`,
	at: `${day}T12:00:00.000Z`,
	person: "ada",
});

const version = (
	number: number,
	from: string,
	askAgain: boolean,
): PolicyVersion => ({
	version: number,
	from,
	text: `text ${number}`,
	hash: `hash ${number}`,
	askAgain,
});

const versions = [
	version(1, "2026-01-01", false),
	version(2, "2026-02-01", false),
	version(3, "2026-03-01", true),
	version(4, "2026-04-01", false),
];
const terms: Policy = { name: "terms", asks: "acceptance", versions };
const news: Policy = { name: "news", asks: "consent", versions };
const notice: Policy = { name: "notice", asks: "nothing", versions };

const owed = (state: State, day: string) =>
	owedOf([terms, news, notice], state, new Date(`${day}T00:00:00.000Z`)).map(
		(each) => [each.policy, each.version, each.again],
	);

test("accepting twice is one fact, a later version another and each kept, and every fact parses", () => {
	const first = decide(initial, accept("terms", 1, "2026-01-02"));
	expect(first).toHaveLength(1);
	expect(Schema.decodeUnknownSync(Fact)(first[0])).toEqual(first[0]);
	const held = first.reduce(apply, initial);
	expect(decide(held, accept("terms", 1, "2026-01-03"))).toEqual([]);
	const both = did(held, accept("terms", 2, "2026-02-02"));
	expect(both.answers).toMatchObject([{ version: 1 }, { version: 2 }]);
});

test("a consent withdrawn reads so at once, withdrawn twice is one fact, given again it stands, and one never given is not withdrawn", () => {
	const gone = did(
		initial,
		accept("news", 1, "2026-01-02"),
		withdraw("news", "2026-01-03"),
	);
	expect(gone.answers).toMatchObject([{ standing: "withdrawn", version: 1 }]);
	expect(decide(gone, withdraw("news", "2026-01-04"))).toEqual([]);
	expect(did(gone, accept("news", 1, "2026-01-05")).answers).toMatchObject([
		{ standing: "accepted" },
	]);
	expect(() => decide(initial, withdraw("news", "2026-01-03"))).toThrow(
		"no consent to news was given",
	);
});

test("a policy in force that asks something is owed until answered, and again once a version asked again is in force", () => {
	expect(owed(initial, "2025-12-31")).toEqual([]);
	expect(owed(initial, "2026-01-02")).toEqual([
		["terms", 1, false],
		["news", 1, false],
	]);
	const held = did(
		initial,
		accept("terms", 1, "2026-01-02"),
		accept("news", 1, "2026-01-02"),
		withdraw("news", "2026-03-02"),
	);
	expect(owed(held, "2026-02-02")).toEqual([]);
	expect(owed(held, "2026-03-03")).toEqual([["terms", 3, true]]);
	expect(owed(held, "2026-04-02")).toEqual([["terms", 4, true]]);
	expect(
		owed(did(held, accept("terms", 4, "2026-04-02")), "2026-04-03"),
	).toEqual([]);
});

test("a consent declined is not owed until a version asked again, and ends one given to an earlier version", () => {
	const no = did(initial, decline("news", 1, "2026-01-02"));
	expect(owed(no, "2026-02-02")).toEqual([["terms", 2, false]]);
	expect(owed(no, "2026-03-03")).toEqual([
		["terms", 3, false],
		["news", 3, true],
	]);
	const ended = did(
		initial,
		accept("news", 1, "2026-01-02"),
		decline("news", 3, "2026-03-02"),
	);
	expect(ended.answers).toMatchObject([
		{ version: 1, standing: "withdrawn" },
		{ version: 3, standing: "declined" },
	]);
	expect(decide(ended, withdraw("news", "2026-03-03"))).toEqual([]);
	expect(owed(ended, "2026-04-02").map(([name]) => name)).toEqual(["terms"]);
});
