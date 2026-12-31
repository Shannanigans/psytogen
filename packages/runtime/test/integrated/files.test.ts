import { createHash } from "node:crypto";
import {
	ask,
	type FileStore,
	flow,
	postgresStore,
	type SentFile,
	scriptedModel,
	startFlow,
} from "@psytogen/flow";
import { ddl } from "@psytogen/flow/schema";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { type Limits, mountWorker, required } from "../../src/worker.js";

const LIMITS: Limits = {
	STEP_TIMEOUT: undefined,
	FLOWS: {},
	ADDRESS_WINDOW: "1 hour",
	ADDRESS_STARTS: undefined,
	ADDRESS_SIGNALS: undefined,
	ADDRESSES: 100_000,
};

const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const FILE: SentFile = {
	by: "user:ada",
	sha256: createHash("sha256").update(PNG).digest("hex"),
	mediaType: "image/png",
	size: PNG.length,
};

test("the files a server hands its worker are where a live ask reads a person's file, under the sender the engine recorded, its bytes sent to the model", async () => {
	await withTestDatabase(async (url) => {
		const reads: string[] = [];
		const files: FileStore = {
			read: (file) =>
				Effect.sync(() => {
					reads.push(`${file.by} ${file.sha256}`);
					return { state: "present", bytes: PNG };
				}),
		};
		const model = scriptedModel([{ text: "A red square." }]);
		const look = flow(
			"Look.see",
			() =>
				ask("see", model, {
					messages: [{ role: "user", text: "What is this?", files: [FILE] }],
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { retry: { answer: "anyone" } },
			},
		);
		const registrations = [
			{ flows: [look], inline: [], followers: [], tables: [], rebuilds: {} },
		];
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					for (const table of required(registrations))
						for (const statement of ddl(table))
							yield* store.sql.unsafe(statement);
					yield* startFlow(store, {
						id: "Look.see:1",
						flow: look,
						input: undefined,
					});
				}),
			),
		);
		let stop: (() => Promise<void>) | undefined;
		try {
			await mountWorker(
				registrations,
				{
					sessions: false,
					closing: (each) => {
						stop = each;
					},
					close: () => {},
					files,
				},
				{
					open: (tables) =>
						Effect.gen(function* () {
							const store = yield* postgresStore(url);
							yield* store.verify(tables);
							return { store };
						}),
					mismatchLines: (mismatch) => mismatch.message.split("\n"),
					limits: LIMITS,
					worker: "test",
				},
			);
			await expect
				.poll(() => model.calls.length, { timeout: 15_000, interval: 100 })
				.toBe(1);
		} finally {
			await stop?.();
		}
		expect(reads).toEqual([`user:ada ${FILE.sha256}`]);
		expect(model.calls[0]?.messages).toEqual([
			{
				role: "user",
				text: "What is this?",
				files: [{ type: "file", mediaType: "image/png", bytes: PNG }],
			},
		]);
	});
});
