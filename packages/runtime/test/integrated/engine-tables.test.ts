import { postgresStore, SchemaMismatch } from "@psytogen/flow";
import { ddl, type RequiredTable, requiredTables } from "@psytogen/flow/schema";
import { Effect } from "effect";
import { describe, expect, test, vi } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { type Limits, mountWorker } from "../../src/worker.js";

const SEAM = vi.hoisted(
	(): RequiredTable => ({
		name: "seam",
		columns: [{ name: "id", type: "text", nullable: false }],
		primaryKey: ["id"],
		unique: [],
		indexes: [],
	}),
);

vi.mock("@psytogen/flow/schema", async (original) => {
	const actual = await original<typeof import("@psytogen/flow/schema")>();
	return {
		...actual,
		requiredTables: { ...actual.requiredTables, seam: SEAM },
	};
});

const LIMITS: Limits = {
	STEP_TIMEOUT: undefined,
	FLOWS: {},
	ADDRESS_WINDOW: "1 hour",
	ADDRESS_STARTS: undefined,
	ADDRESS_SIGNALS: undefined,
	ADDRESSES: 100_000,
};

async function mounted(url: string): Promise<unknown> {
	let stop: (() => Promise<void>) | undefined;
	try {
		await mountWorker(
			[],
			{
				sessions: false,
				closing: (each) => {
					stop = each;
				},
				close: () => {},
			},
			{
				open: (required) =>
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.verify(required);
						return { store };
					}),
				mismatchLines: (mismatch) => mismatch.message.split("\n"),
				limits: LIMITS,
				worker: "test",
			},
		);
		return undefined;
	} catch (error) {
		return error;
	} finally {
		await stop?.();
	}
}

const run = (url: string, statements: readonly string[]) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				for (const statement of statements) yield* store.sql.unsafe(statement);
			}),
		),
	);

describe("the worker's mount takes every table the engine requires, a second given by this file alone among them", () => {
	test("refused on an empty database, naming each table; with the engine's own, naming the second alone; with it, mounted", async () => {
		await withTestDatabase(async (url) => {
			const empty = await mounted(url);
			expect(empty).toBeInstanceOf(SchemaMismatch);
			expect((empty as SchemaMismatch).message.split("\n")).toEqual([
				"facts: the table expected, none found",
				"instances: the table expected, none found",
				"open_requests: the table expected, none found",
				"person_streams: the table expected, none found",
				"person_marks: the table expected, none found",
				"model_costs: the table expected, none found",
				"seam: the table expected, none found",
			]);
			await run(url, [
				...ddl(requiredTables.facts),
				...ddl(requiredTables.instances),
				...ddl(requiredTables.openRequests),
				...ddl(requiredTables.personStreams),
				...ddl(requiredTables.personMarks),
				...ddl(requiredTables.modelCosts),
			]);
			const facts = await mounted(url);
			expect(facts).toBeInstanceOf(SchemaMismatch);
			expect((facts as SchemaMismatch).message).toBe(
				"seam: the table expected, none found",
			);
			await run(url, ddl(SEAM));
			expect(await mounted(url)).toBeUndefined();
		});
	});
});
