import { memoryStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { registry, versionOf } from "../registry.ts";
import { read } from "./read.ts";

const NOBODY = callerOn("http", undefined);

const ran = (
	input: { name: string; version?: number },
	caller: ReturnType<typeof callerOn> = NOBODY,
) =>
	Effect.runPromise(
		Effect.result(runService(read, input, caller, memoryStore())),
	);

test("read answers anyone, signed in or not, each policy's version in force with its text and hash", async () => {
	for (const { name } of registry) {
		const found = versionOf(registry, name, undefined, new Date());
		if (found === undefined) continue;
		const { version, text, hash } = found.version;
		for (const caller of [NOBODY, callerOn("http", { id: "ada" })]) {
			expect(await ran({ name }, caller)).toMatchObject({
				_tag: "Success",
				success: { name, version, text, hash },
			});
		}
	}
});

test("read refuses an unknown name and an unknown version not found, in the same words", async () => {
	const name = registry[0]?.name ?? "terms";
	const unknown = await ran({ name: "no such policy" });
	expect(unknown).toMatchObject({
		_tag: "Failure",
		failure: { kind: "not found" },
	});
	expect(await ran({ name, version: -1 })).toEqual(unknown);
});
