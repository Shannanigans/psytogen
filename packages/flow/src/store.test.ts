import { inspect } from "node:util";
import { Cause, Effect, Exit, Redacted } from "effect";
import { describe, expect, test } from "vitest";
import { connectionStringProblem, postgresStore } from "./store.js";

const password = "not-a-real-password-0123456789";

describe("postgresStore", () => {
	test.each([
		[
			"is no URL",
			`postgres://u:${password}@[bad/db`,
			"the connection string is not a URL",
		],
		[
			"holds a password in its query",
			`postgres://postgres@127.0.0.1:1/postgres?password=${password}-head&sslmode=${password}-tail`,
			"the connection string holds a password in its query",
		],
		[
			"holds an @ after a ?",
			`postgres://localhost:123?sslmode=${password}-tail@127.0.0.1:1/postgres`,
			"the connection string holds an @ after its host",
		],
		[
			"holds an @ after a #",
			`postgres://localhost:123?sslmode=${password}-tail#x@127.0.0.1:1/postgres`,
			"the connection string holds an @ after its host",
		],
		[
			"holds an @ in its path",
			`postgres://localhost:123/${password}-tail@127.0.0.1:1/postgres`,
			"the connection string holds an @ after its host",
		],
		[
			"holds a key in its query the store does not read",
			`postgres://postgres@127.0.0.1:1/postgres?pwd=${password}-head&sslmode=${password}-tail`,
			"the connection string holds a key in its query the store does not read",
		],
	])(
		"a connection string that %s fails naming nothing of it",
		async (_, url, line) => {
			for (const given of [url, Redacted.make(url)] as const) {
				const exit = await Effect.runPromiseExit(
					Effect.scoped(
						Effect.flatMap(postgresStore(given), (store) => store.clock),
					),
				);
				expect(Exit.isFailure(exit)).toBe(true);
				if (!Exit.isFailure(exit)) return;
				const inspected = inspect(exit, { depth: Number.POSITIVE_INFINITY });
				const pretty = Cause.pretty(exit.cause);
				for (const shown of [inspected, pretty, JSON.stringify(exit)]) {
					expect(shown).not.toContain(password);
				}
				for (const shown of [inspected, pretty]) {
					expect(shown).toContain(line);
				}
			}
		},
	);
});

test("connectionStringProblem takes each key the driver reads", () => {
	const url =
		"postgres://u:fake%40b%3Fc%2Fd%23e@[::1]:1/db?host=h&port=1&user=u&dbname=d&application_name=a&options=-c%20x%3Dy&connect_timeout=1&sslmode=disable";
	expect(connectionStringProblem(url)).toBeUndefined();
	expect(connectionStringProblem(Redacted.make(url))).toBeUndefined();
});
