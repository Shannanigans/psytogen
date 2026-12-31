import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import {
	evaluate,
	FlowContext,
	flow,
	historyAt,
	historyText,
	modelJudge,
	type PostgresStore,
	postgresStore,
	readHistory,
	recordHistory,
	runFlow,
	scriptedModel,
	scriptedPerson,
	stage,
	step,
	visible,
	wait,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

const ID = "Order.fulfil:Order-1";

const definition = flow(
	"Order.fulfil",
	() =>
		Effect.gen(function* () {
			yield* step(
				"create",
				Effect.gen(function* () {
					yield* stage({
						entityId: "Order-1",
						facts: [{ type: "OrderCreated", id: "Order-1" }],
					});
					return { result: 1 };
				}),
			);
			yield* wait("pause", "10 millis");
		}),
	{ version: "1", input: Schema.Struct({}) },
);

const readWhole = async (url: string, id: string) => {
	const text = await readHistory(url, id, { limit: 100, whole: true });
	if (typeof text !== "string") return text;
	const dir = mkdtempSync(join(tmpdir(), "psytogen-history-"));
	try {
		const path = join(dir, "x.history.json");
		writeFileSync(path, text);
		return await Effect.runPromise(
			historyAt(path, () => Effect.die(new Error("no file"))),
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

const present = async (url: string): Promise<boolean> => {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const table = await client.query<{ present: boolean }>(
			"SELECT to_regclass('facts') IS NOT NULL AS present",
		);
		return table.rows[0]?.present === true;
	} finally {
		await client.end();
	}
};

describe("readHistory on postgresStore", () => {
	test("a run flow: readHistory equals recordHistory on the same database, its text the bytes historyAt writes; an unknown id is undefined", async () => {
		await withTestDatabase(async (url) => {
			const dir = mkdtempSync(join(tmpdir(), "psytogen-history-"));
			try {
				const path = join(dir, "x.history.json");
				const recorded = await Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const store = yield* postgresStore(url);
							yield* store.setup;
							yield* runFlow(definition, {
								store,
								id: ID,
								input: {},
								worker: "w0",
							});
							return yield* historyAt(path, () => recordHistory(store, ID));
						}),
					),
				);
				const got = await readWhole(url, ID);
				expect(got).toStrictEqual(recorded);
				if (got === undefined || "refused" in got)
					throw new Error("no history");
				expect([...new Set(got.facts.map((f) => f.entityId))]).toEqual([
					ID,
					"Order-1",
				]);
				expect(got.facts.map((f) => f.kind)).toEqual([
					"flow_started",
					"step_started",
					"step_completed",
					"wait_started",
					"wait_ended",
					"flow_completed",
					"OrderCreated",
				]);
				expect(historyText(got)).toBe(readFileSync(path, "utf8"));
				expect(await readWhole(url, "Order.fulfil:nope")).toBeUndefined();
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		});
	});

	test("readHistory never creates the table: on a database without one it rejects, and there is still none", async () => {
		await withTestDatabase(async (url) => {
			expect(await present(url)).toBe(false);
			await expect(
				readHistory(url, ID, { limit: 100, whole: false }),
			).rejects.toThrow(/facts/);
			expect(await present(url)).toBe(false);
		});
	});
});

describe("evaluate on a history read from postgresStore", () => {
	const reading = (seen: Array<number>) =>
		flow(
			"reading",
			() =>
				step(
					"read",
					Effect.gen(function* () {
						const { store } = yield* FlowContext;
						const held = visible(yield* Effect.orDie(store.load("item-1")));
						seen.push(held.length);
						yield* stage({ entityId: "item-1", facts: [{ type: "noted" }] });
						return { result: held.length };
					}),
				),
			{ version: "1", input: Schema.Struct({}) },
		);

	test("item-1's fact forced into flow_started's millisecond, later in it: readHistory holds both at one millisecond, and evaluate at cut 1 sees no fact, differing []", async () => {
		await withTestDatabase(async (url) => {
			await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* runFlow(reading([]), {
							store,
							id: "f:reading-1",
							input: {},
							worker: "w0",
						});
						yield* store.sql`UPDATE facts SET recorded_at = (SELECT
							date_trunc('milliseconds', recorded_at) + interval '999 microseconds'
							FROM facts WHERE entity_id = 'f:reading-1' AND seq = 1)
							WHERE entity_id = 'item-1' AND seq = 1`;
					}),
				),
			);
			const history = await readWhole(url, "f:reading-1");
			if (history === undefined || "refused" in history)
				throw new Error("no history");
			const at = (id: string, seq: number) =>
				history.facts
					.find((f) => f.entityId === id && f.seq === seq)
					?.recordedAt.getTime();
			expect(at("item-1", 1)).toBeDefined();
			expect(at("item-1", 1)).toBe(at("f:reading-1", 1));
			const seen: Array<number> = [];
			const result = await Effect.runPromise(
				evaluate({
					case: "recorded",
					name: "reading",
					history,
					flow: reading(seen),
					point: { name: "after-start" },
					change: "none",
					person: scriptedPerson({}),
					judge: modelJudge(
						scriptedModel([{ text: '{"score": 1, "reason": "ok"}' }]),
						"Score 1.",
					),
				}),
			);
			expect(seen).toEqual([0]);
			expect(result.differing).toEqual([]);
		});
	});
});

describe("readHistory a page at a time", () => {
	const F = "Note.long:n-1";
	const filler = (n: number) =>
		Array.from({ length: n }, (_, i) => ({ type: "noted", n: i }));
	const seed = (store: PostgresStore) =>
		store.append([
			{
				entityId: F,
				facts: [
					{ type: "flow_started", flow: "Note.long", input: {}, version: "1" },
					...filler(8),
					{
						type: "step_completed",
						step: "a",
						result: 1,
						entities: ["A-1", "B-1"],
						reads: ["R-1"],
					},
					...filler(9),
					{
						type: "step_completed",
						step: "b",
						result: 1,
						entities: ["B-1"],
						reads: ["A-1", "C-1", F],
					},
					...filler(228),
				],
			},
			{ entityId: "A-1", facts: filler(120) },
			{ entityId: "B-1", facts: filler(3) },
			{ entityId: "C-1", facts: filler(1) },
		]);

	test("pages of 100 walked by next are recordHistory's facts in order, once each; whole is historyText's bytes, by after id; a from naming no fact refused", async () => {
		await withTestDatabase(async (url) => {
			const recorded = await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* seed(store);
						return yield* recordHistory(store, F);
					}),
				),
			);
			expect(recorded.facts).toHaveLength(372);
			const walked: Array<{ entityId: string; seq: number }> = [];
			const nexts: Array<string | undefined> = [];
			let from: string | undefined;
			do {
				const text = await readHistory(url, F, {
					from,
					limit: 100,
					whole: false,
				});
				if (typeof text !== "string") throw new Error("no page");
				const page = JSON.parse(text) as {
					id: string;
					facts: Array<{ entityId: string; seq: number }>;
					next?: string;
				};
				expect(page.id).toBe(F);
				expect(page.facts.length).toBeLessThanOrEqual(100);
				walked.push(
					...page.facts.map(({ entityId, seq }) => ({ entityId, seq })),
				);
				const last = page.facts.at(-1);
				if (page.next !== undefined)
					expect(page.next).toBe(`${last?.seq}:${last?.entityId}`);
				nexts.push(page.next);
				from = page.next;
			} while (from !== undefined);
			expect(nexts).toEqual([
				"100:Note.long:n-1",
				"200:Note.long:n-1",
				"52:A-1",
				undefined,
			]);
			expect(walked).toEqual(
				recorded.facts.map(({ entityId, seq }) => ({ entityId, seq })),
			);
			expect(await readHistory(url, F, { limit: 100, whole: true })).toBe(
				historyText(recorded),
			);
			expect(
				await readHistory(url, F, { by: "user:ann", limit: 100, whole: true }),
			).toBe(historyText({ ...recorded, by: "user:ann" }));
			for (const from of [
				"121:A-1",
				"1:R-2",
				"1:R-1",
				"A-1",
				"0:A-1",
				"01:A-1",
				"2147483648:A-1",
				`1:${"A".repeat(2677)}`,
				"",
			])
				expect(
					await readHistory(url, F, { from, limit: 100, whole: false }),
				).toEqual({
					refused: `--from names no fact of ${F}'s history; next: give the next a page of it printed, or no --from for its first page`,
				});
		});
	});

	test("written whole while the flow is written, a history is the journal at the instant its walk began", async () => {
		await withTestDatabase(async (url) => {
			const onStore = <A, E>(
				use: (store: PostgresStore) => Effect.Effect<A, E>,
			) =>
				Effect.runPromise(
					Effect.scoped(Effect.flatMap(postgresStore(url), use)),
				);
			await onStore((store) => Effect.andThen(store.setup, seed(store)));
			const begun = await onStore((store) => recordHistory(store, F));
			const parts: Array<string> = [];
			const written = await readHistory(
				url,
				F,
				{ limit: 10, whole: true },
				async (part) => {
					if (parts.length === 0)
						await onStore((store) =>
							store.append([
								{ entityId: "A-1", facts: filler(5) },
								{
									entityId: F,
									facts: [
										{
											type: "step_completed",
											step: "c",
											result: 1,
											entities: ["D-1"],
										},
									],
								},
								{ entityId: "D-1", facts: filler(2) },
							]),
						);
					parts.push(part);
				},
			);
			expect(written).toBe("");
			expect(parts).toHaveLength(39);
			expect(parts.join("")).toBe(historyText(begun));
			const after = await onStore((store) => recordHistory(store, F));
			expect(after.facts).toHaveLength(begun.facts.length + 8);
		});
	});
});
