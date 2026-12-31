import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import { SET_ROLE_REFUSED } from "../rule.ts";
import { setRole } from "./setRole.ts";

const SOURCES: readonly Calling["source"][] = [
	"trpc",
	"http",
	"mcp",
	"agent",
	"command",
	"page",
	"step",
];
const EMAIL = "bob@example.com";
const ADA = { id: "ada", role: ADMIN };

const ran = (calling: Calling, role: string | null, email = EMAIL) =>
	Effect.runPromise(
		Effect.result(
			runService(setRole, { email, id: "bob", role }, calling, memoryStore()),
		),
	);

test("setRole refuses nobody and a signed-in user who is not an admin in its rule's words, whichever surface runs it and whatever role is asked", async () => {
	for (const source of SOURCES) {
		for (const user of [undefined, { id: "bob", role: null }]) {
			for (const role of [ADMIN, null, "not a role"]) {
				expect(
					await ran(callerOn(source, user), role),
					`${source} ${JSON.stringify(user)} ${role}`,
				).toMatchObject({ _tag: "Failure", failure: SET_ROLE_REFUSED });
			}
		}
	}
});

test("setRole refuses an admin a role roles.ts does not list, invalid, naming the roles and not the one given", async () => {
	const refused = await ran({ source: "command", user: ADA }, "not a role");
	expect(refused).toMatchObject({
		_tag: "Failure",
		failure: {
			kind: "invalid",
			reason: expect.stringContaining(ROLES.join(", ")),
		},
	});
	expect(refused).not.toMatchObject({
		failure: { reason: expect.stringContaining("not a role") },
	});
});

test("setRole admits an admin naming the account whichever surface runs it: on a store with no database its write is staged and never run, so this holds the email lowercased and the role it answers, never that a row is written", async () => {
	for (const source of SOURCES) {
		for (const role of [ADMIN, null]) {
			expect(
				await ran(callerOn(source, ADA), role, "Bob@Example.com"),
				source,
			).toMatchObject({ _tag: "Success", success: { email: EMAIL, role } });
		}
	}
});

test("an input with no role does not decode: a role is taken away by null, never by leaving it out", () => {
	expect(Schema.decodeUnknownResult(setRole.input)({ email: EMAIL })._tag).toBe(
		"Failure",
	);
	expect(
		Schema.decodeUnknownResult(setRole.input)({ email: EMAIL, role: null })
			._tag,
	).toBe("Success");
});
