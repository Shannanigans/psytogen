import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { noJournal, refuse, runService, service } from "@psytogen/flow";
import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { outFile } from "./gateways/outFile.js";
import { HISTORY_PAGE, historyFileText, type ReadHistory } from "./history.js";
import { AS_NOBODY } from "./served.js";

describe("psytogen history's read", () => {
	test("a page of HISTORY_PAGE facts, after --from when given; given a write, every page as one case written there, --by handed on", async () => {
		const asked: Array<Parameters<ReadHistory>> = [];
		const reader: ReadHistory = async (...args) => {
			asked.push(args);
			return "text";
		};
		const write = (_part: string) => {};
		expect(
			await historyFileText(
				"f:1",
				"postgres://x",
				{ from: "3:Order-1" },
				reader,
			),
		).toBe("text");
		await historyFileText(
			"f:1",
			"postgres://x",
			{ by: "user:ann", write },
			reader,
		);
		expect(HISTORY_PAGE).toBe(100);
		expect(asked).toEqual([
			["postgres://x", "f:1", { from: "3:Order-1", by: undefined, limit: 100 }],
			[
				"postgres://x",
				"f:1",
				{ by: "user:ann", limit: 100, whole: true },
				write,
			],
		]);
	});

	test("a reader that rejects rejects", async () => {
		await expect(
			historyFileText("f:1", "postgres://x", {}, () =>
				Promise.reject(new Error("connect ECONNREFUSED")),
			),
		).rejects.toThrow("ECONNREFUSED");
	});

	test("--out's file is moved into place once whole; a walk refused, or a part that cannot be written, leaves the file as it was and nothing beside it", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-out-"));
		try {
			const path = join(dir, "c.history.json");
			writeFileSync(path, "good");
			const parts = (write: (part: string) => void) =>
				Effect.sync(() => {
					write("half ");
					write("a case");
				});
			const out = (written: Parameters<typeof outFile>[1]) =>
				Effect.runPromiseExit(
					runService(
						service({
							name: "out",
							description: "Writes the file.",
							input: Schema.Struct({}),
							run: () => outFile(path, written),
						}),
						{},
						AS_NOBODY,
						noJournal,
					),
				);
			const refused = await out((write) =>
				Effect.andThen(parts(write), refuse("no flow", "name one")),
			);
			const unwritten = await out((write) =>
				Effect.catch(
					Effect.try({
						try: () => write(7 as unknown as string),
						catch: () => "unwritten",
					}),
					() => refuse("cannot read the journal: a write failed", "again"),
				),
			);
			expect(
				[refused, unwritten].map((exit) =>
					Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit,
				),
			).toEqual([
				{ reason: "no flow", next: "name one" },
				expect.objectContaining({ code: "ERR_INVALID_ARG_TYPE" }),
			]);
			expect([readFileSync(path, "utf8"), readdirSync(dir)]).toEqual([
				"good",
				["c.history.json"],
			]);
			expect(Exit.isSuccess(await out(parts))).toBe(true);
			expect([readFileSync(path, "utf8"), readdirSync(dir)]).toEqual([
				"half a case",
				["c.history.json"],
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
