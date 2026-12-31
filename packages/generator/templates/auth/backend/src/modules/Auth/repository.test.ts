import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { JournalStore, memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { memoryUsers } from "../../../test/users.ts";
import { roleOf, userOf } from "./repository.ts";

const SOURCE = join(import.meta.dirname, "../..");

test("a store with no database refuses to read a user, unless a test names its users", async () => {
	const read = Effect.all([userOf("root"), roleOf("root"), roleOf("bob")]).pipe(
		Effect.provideService(JournalStore, memoryStore()),
	);
	await expect(Effect.runPromise(read)).rejects.toThrow(
		"this store has no database",
	);
	expect(
		await Effect.runPromise(read.pipe(memoryUsers({ root: "admin" }))),
	).toEqual([{ id: "root", role: "admin" }, "admin", null]);
});

test("no file but a test or an eval imports the tests' harness or provides the user table", () => {
	const production = readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
		.filter((file) => /\.tsx?$/.test(file))
		.filter((file) => !/\.(test|eval)\.tsx?$/.test(file));
	const reaching = production.filter((file) => {
		const text = readFileSync(join(SOURCE, file), "utf8");
		return (
			/["'](\.\.\/)+test\//.test(text) ||
			(/\bUserTable\b/.test(text) &&
				file !== join("modules", "Auth", "repository.ts"))
		);
	});
	expect(reaching).toEqual([]);
});
