import { Effect, Schema } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import {
	flow,
	otlpProblems,
	postgresStore,
	readTrace,
	runFlow,
	step,
	toOtlp,
	traceOf,
	traceProblems,
	wait,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

const ID = "Order.fulfil:Order-1";

const definition = flow(
	"Order.fulfil",
	() =>
		Effect.gen(function* () {
			yield* step(
				"prepare",
				Effect.as(Effect.sleep("150 millis"), { result: "ready" }),
			);
			yield* wait("pause", "1 second");
			yield* step(
				"ship",
				Effect.as(Effect.sleep("150 millis"), { result: "shipped" }),
			);
		}),
	{ version: "1", input: Schema.Struct({}) },
);

const probe = async (url: string) => {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const table = await client.query<{ present: boolean }>(
			"SELECT to_regclass('facts') IS NOT NULL AS present",
		);
		const present = table.rows[0]?.present === true;
		const rows = present
			? (
					await client.query<{ seq: number; recorded_at: Date }>(
						"SELECT seq, recorded_at FROM facts WHERE entity_id = $1 ORDER BY seq",
						[ID],
					)
				).rows
			: [];
		return {
			present,
			times: new Map(rows.map((r) => [r.seq, r.recorded_at.toISOString()])),
		};
	} finally {
		await client.end();
	}
};

describe("readTrace on postgresStore", () => {
	test("a step, a 1 s wait and a step: the trace equals the fold over load, every time a row's recorded_at; an unknown id is undefined", async () => {
		await withTestDatabase(async (url) => {
			const rows = await Effect.runPromise(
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
						return yield* store.load(ID);
					}),
				),
			);
			expect(rows.map((f) => f.kind)).toEqual([
				"flow_started",
				"step_started",
				"step_completed",
				"wait_started",
				"wait_ended",
				"step_started",
				"step_completed",
				"flow_completed",
			]);
			const got = await readTrace(url, ID);
			expect(got).toStrictEqual(traceOf(ID, rows, 8));
			if (got === undefined) throw new Error("no trace");
			expect(got.traceId).toBe("b9a0741b3a2aa591e142619590ca06f2");
			expect(got.spans.map((s) => [s.name, s.id, s.end !== undefined])).toEqual(
				[
					["flow Order.fulfil", "333e5f40ee44b3df", true],
					["step prepare", "d7816a34cf2ea1db", true],
					["wait pause", "75a6749440f66702", true],
					["step ship", "09611f9ddedb1a37", true],
				],
			);
			const { times } = await probe(url);
			expect(times.size).toBe(8);
			for (const span of got.spans) {
				expect(span.start).toBe(times.get(span.seq));
			}
			const held = new Set(times.values());
			const used = got.spans.flatMap((s) => [
				s.start,
				...(s.end === undefined ? [] : [s.end]),
				...s.events.map((e) => e.time),
			]);
			expect(used.filter((t) => !held.has(t))).toEqual([]);
			expect(got.last).toBe(times.get(8));
			const doc = toOtlp(got);
			expect(otlpProblems(doc)).toEqual([]);
			expect(traceProblems(doc)).toEqual([]);
			expect(await readTrace(url, "Order.fulfil:nope")).toBeUndefined();
		});
	});

	test("readTrace never creates the table: on a database without one it rejects, and there is still none", async () => {
		await withTestDatabase(async (url) => {
			expect((await probe(url)).present).toBe(false);
			await expect(readTrace(url, ID)).rejects.toThrow(/facts/);
			expect((await probe(url)).present).toBe(false);
		});
	});
});
