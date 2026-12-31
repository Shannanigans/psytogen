import { type Calling, memoryStore, runService } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import type { Auth } from "../auth.ts";
import { signInLibrary, useSignInLibrary } from "../library.ts";
import { provision } from "./provision.ts";

vi.mock("../repository.ts", async (actual) => ({
	...(await actual<typeof import("../repository.ts")>()),
	unprovedOf: () => Effect.succeed(undefined),
}));

const EMAIL = "ada@example.com";
const SECRET = "correct-horse-battery";
const NOBODY: Calling = { source: "command", user: undefined };

const library = (hashed: string[]): Auth =>
	({
		$context: Promise.resolve({
			password: {
				config: { minPasswordLength: 8, maxPasswordLength: 128 },
				hash: async (password: string) => {
					hashed.push(password);
					return "salt:key";
				},
			},
			generateId: ({ model }: { model: string }) => `${model}-1`,
		}),
	}) as unknown as Auth;

const ran = (input: typeof provision.input.Type) =>
	Effect.runPromise(
		Effect.result(runService(provision, input, NOBODY, memoryStore())),
	);

afterEach(() => useSignInLibrary(undefined));

test("a user is made for nobody signed in, with the library's id and its hash of the password, the email lowercased, where the server's reach hands no code the whole library", async () => {
	const hashed: string[] = [];
	useSignInLibrary(() => library(hashed), "credentials");
	expect(() => signInLibrary()).toThrow("no sign-in library");
	const made = await ran({
		email: "Ada@Example.com",
		role: ADMIN,
		password: Redacted.make(SECRET),
	});
	expect(made).toMatchObject({
		_tag: "Success",
		success: { id: "user-1", email: EMAIL, role: ADMIN },
	});
	expect(hashed).toEqual([SECRET]);
});

test("a password outside the library's lengths is refused invalid, naming them and not the password, and none is hashed", async () => {
	const hashed: string[] = [];
	useSignInLibrary(() => library(hashed));
	for (const typed of ["z", "z".repeat(129)]) {
		const refused = await ran({
			email: EMAIL,
			role: null,
			password: Redacted.make(typed),
		});
		expect(refused).toMatchObject({
			_tag: "Failure",
			failure: {
				kind: "invalid",
				reason: "the password must be 8 to 128 characters",
			},
		});
		expect(JSON.stringify(refused)).not.toContain(typed);
	}
	expect(hashed).toEqual([]);
});

test("given no password and the account's id, a role is given and no library is built; a role roles.ts does not list is refused invalid, naming the roles and not the one given", async () => {
	useSignInLibrary(() => {
		throw new Error("the role form built the sign-in library");
	});
	expect(
		await ran({ email: "Ada@Example.com", id: "ada", role: ADMIN }),
	).toMatchObject({
		_tag: "Success",
		success: { given: true, email: EMAIL, id: "ada", role: ADMIN },
	});
	const refused = await ran({
		email: EMAIL,
		role: "not a role",
		password: Redacted.make(SECRET),
	});
	expect(refused).toMatchObject({
		_tag: "Failure",
		failure: {
			kind: "invalid",
			reason: expect.stringContaining(ROLES.join(", ")),
		},
	});
	expect(JSON.stringify(refused)).not.toContain("not a role");
});
