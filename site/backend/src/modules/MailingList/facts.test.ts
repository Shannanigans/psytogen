import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { historyAt, readFact } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { Fact, upcast, versions } from "./facts.ts";

/** The server's directory: this file is `src/modules/MailingList/facts.test.ts`. */
const SERVER = join(import.meta.dirname, "../../..");

const histories = ["src", "test"].flatMap((directory) =>
	existsSync(join(SERVER, directory))
		? readdirSync(join(SERVER, directory), { recursive: true })
				.map((path) => join(directory, String(path)))
				.filter((path) => path.endsWith(".history.json"))
				.sort()
		: [],
);

test("every recorded history's facts of the module's kinds read", async () => {
	const unread: string[] = [];
	for (const path of histories) {
		const history = await Effect.runPromise(
			historyAt(join(SERVER, path), () =>
				Effect.die(new Error(`${path} is gone`)),
			),
		);
		for (const fact of history.facts) {
			try {
				readFact(fact, Fact, { versions, upcast });
			} catch (error) {
				unread.push(`${path}: ${String(error)}`);
			}
		}
	}
	expect(unread).toEqual([]);
});
