import {
	agents,
	allOf,
	anyOf,
	anyone,
	hasRole,
	isListed,
	isOwner,
	isStarter,
	JournalStore,
	memoryStore,
	type Rule,
	rule,
	signedIn,
} from "@psytogen/flow";
import { ACTED_FOR, approversWords } from "@psytogen/mapper";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { REQUESTS } from "./agent-type.js";
import { approversFrom, UNASKABLE } from "./answers.js";

const ROLES = ["admin", "reviewer", "billingManager"];
const CALL = { name: "inspect", input: { id: "one" } };

const asked = (
	rules: Parameters<typeof approversFrom>[0],
	party = "user:ada",
) =>
	Effect.runSync(
		Effect.result(approversFrom(rules, ROLES)(CALL, party)).pipe(
			Effect.provideService(JournalStore, memoryStore()),
		),
	);

describe("approversFrom", () => {
	test("a role rule is answered by its roles' holders alone, never the person the agent acts for", () => {
		expect(asked({ inspect: rule(hasRole("reviewer")) })).toMatchObject({
			success: ["role:reviewer"],
		});
		expect(
			asked({
				inspect: rule(anyOf(hasRole("admin"), hasRole("billingManager"))),
			}),
		).toMatchObject({ success: ["role:admin", "role:billingManager"] });
		expect(
			asked({ inspect: rule(hasRole("reviewer")) }, "agent:support"),
		).toMatchObject({ success: ["role:reviewer"] });
	});

	test("a rule admitting a record's owner, starter or listed caller is answered by the person the agent acts for too; one admitting them only with a role is refused; an agent acting for itself asks the roles alone", () => {
		expect(
			asked({ inspect: rule(anyOf(hasRole("admin"), isOwner)) }),
		).toMatchObject({ success: ["user:ada", "role:admin"] });
		for (const each of [rule(isOwner), rule(isStarter), rule(isListed)]) {
			expect(asked({ inspect: each })).toMatchObject({
				success: ["user:ada"],
			});
			expect(asked({ inspect: each }, "agent:support")).toMatchObject({
				failure: REQUESTS.nobody("inspect"),
			});
		}
		expect(
			asked({ inspect: rule(allOf(hasRole("admin"), isOwner)) }),
		).toMatchObject({ failure: UNASKABLE("inspect") });
		expect(
			asked({ inspect: rule(anyOf(hasRole("admin"), isOwner)) }, "agent:x"),
		).toMatchObject({ success: ["role:admin"] });
	});

	test("a rule as wide as signed in, and a tool with no rule, are answered by the person the agent acts for; an agent acting for itself asks nobody", () => {
		for (const rules of [
			{ inspect: rule(signedIn) },
			{ inspect: rule(anyone) },
			{ inspect: rule(anyOf(signedIn, hasRole("admin"))) },
			{},
			{ lookup: rule(hasRole("admin")) },
		]) {
			expect(asked(rules)).toMatchObject({ success: ["user:ada"] });
			expect(asked(rules, "agent:support")).toMatchObject({
				failure: REQUESTS.nobody("inspect"),
			});
		}
	});

	test("a rule the probe cannot ask safely names no role: one that throws, one answering a promise, one admitting a holder only where no record or no owner is read", () => {
		const admin = (caller: Parameters<Rule>[0]) =>
			caller.user?.role === "admin";
		const unsafe: ReadonlyArray<Rule<{ readonly owner?: string }>> = [
			() => {
				throw new Error("unread");
			},
			(async () => true) as unknown as Rule,
			(caller, record) => record === undefined && admin(caller),
			(caller, record) =>
				admin(caller) && (record?.owner ?? "") === caller.user?.id,
		];
		for (const each of unsafe) {
			expect(asked({ inspect: each })).toMatchObject({
				failure: UNASKABLE("inspect"),
			});
		}
	});

	test("the map's words are what it answers, for every rule the generator writes and every word of a rule as the map reads it, named or not, for a person and for an agent acting for itself; a rule the map reads as a custom rule names no one on the map", () => {
		const reviewerOwns = allOf(hasRole("reviewer"), isOwner);
		const read: ReadonlyArray<readonly [Rule<never>, string]> = [
			[rule(anyone), "anyone"],
			[rule(signedIn), "signed-in"],
			[rule(anyOf(signedIn, hasRole("admin"))), "signed-in"],
			[rule(hasRole("reviewer")), "role:reviewer"],
			[rule(allOf(signedIn, hasRole("admin"))), "role:admin"],
			[
				rule(anyOf(hasRole("admin"), hasRole("reviewer"))),
				"role:admin or role:reviewer",
			],
			[
				rule(anyOf(hasRole("reviewer"), hasRole("billingManager"))),
				"role:billingManager or role:reviewer",
			],
			[rule(anyOf(hasRole("admin"), isOwner)), "owner or role:admin"],
			[rule(anyOf(hasRole("admin"), isStarter)), "starter or role:admin"],
			[rule(anyOf(hasRole("admin"), agents)), "agents or role:admin"],
			[rule(isOwner), "owner"],
			[rule(isStarter), "starter"],
			[rule(isListed), "listed callers"],
			[rule(agents), "agents"],
			[rule(anyOf()), "no one"],
			[rule(allOf()), "no one"],
			[rule(allOf(hasRole("admin"), isOwner)), "custom rule"],
			[rule(anyOf(hasRole("admin"), reviewerOwns)), "custom rule"],
		];
		const words = (answer: ReturnType<typeof asked>, party: string) =>
			answer._tag === "Failure"
				? ["no one"]
				: answer.success.map((a) => (a === party ? ACTED_FOR : a)).sort();
		const said = (text: string) => text.split(" or ").sort();
		for (const [each, admits] of read) {
			for (const [party, actsFor] of [
				["user:ada", "sender"],
				["agent:support", "itself"],
			] as const) {
				expect(said(approversWords(admits, true, actsFor)), admits).toEqual(
					admits === "custom rule"
						? ["custom rule"]
						: words(asked({ inspect: each }, party), party),
				);
				expect(said(approversWords(admits, false, actsFor)), admits).toEqual(
					words(asked({ lookup: each }, party), party),
				);
			}
		}
	});
});
