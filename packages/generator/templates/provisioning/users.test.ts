import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import { LIST_USERS_REFUSED } from "../rule.ts";
import { users } from "./users.ts";

const SOURCES: readonly Calling["source"][] = [
	"trpc",
	"http",
	"mcp",
	"agent",
	"command",
	"page",
	"step",
];

test("users refuses nobody, a signed-in user holding no role and one holding any role but admin in one set of words, whichever surface runs it, an agent's call for that person among them", async () => {
	const others = ROLES.filter((role) => role !== ADMIN);
	for (const source of SOURCES) {
		for (const user of [
			undefined,
			{ id: "bob", role: null },
			...others.map((role) => ({ id: "bob", role })),
		]) {
			expect(
				await Effect.runPromise(
					Effect.result(
						runService(users, {}, callerOn(source, user), memoryStore()),
					),
				),
				`${source} ${JSON.stringify(user)}`,
			).toMatchObject({ _tag: "Failure", failure: LIST_USERS_REFUSED });
		}
	}
});

test("a page of more than 50, of none, or after a cursor longer than an id may be does not decode", () => {
	for (const input of [
		{ limit: 51 },
		{ limit: 0 },
		{ before: "x".repeat(2677) },
	]) {
		expect(Schema.decodeUnknownResult(users.input)(input)._tag).toBe("Failure");
	}
	expect(Schema.decodeUnknownResult(users.input)({ limit: 50 })._tag).toBe(
		"Success",
	);
});
