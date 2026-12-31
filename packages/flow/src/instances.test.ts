import { Effect } from "effect";
import { expect, test } from "vitest";
import {
	history,
	listsAreTheRows,
	rowsAreTheFold,
	type Written,
} from "../test/fixtures/histories.ts";
import { Spent } from "./flow.js";
import { inboxOf } from "./id.js";
import { advanceRow, readOf, rowOf, touchedBy } from "./instances.js";
import { journalFact } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { failureFacts } from "./runner.js";
import type { Fact, Store, Write } from "./store.js";

const HISTORIES = 200;
const LENGTH = 40;

const everyFact = (store: Store, written: Written) =>
	Effect.gen(function* () {
		const facts: Array<Fact> = [];
		const ids = [...written.flows, ...written.others];
		for (const id of new Set([...ids, ...ids.map(inboxOf)])) {
			facts.push(...(yield* store.load(id)));
		}
		return facts;
	});

test(`on the memory store, after every append and fork of ${HISTORIES} random histories of ${LENGTH}, each flow's row equals its journal and inbox folded whole, its due the rule's and runnable exactly when that is due, and no other entity has one; at each history's end each starter's list is exactly their current segments started from outside, newest first, paged alike; a store seeded with a history's facts holds the same rows`, async () => {
	for (let seed = 1; seed <= HISTORIES; seed += 1) {
		const store = memoryStore();
		const written = await Effect.runPromise(
			history(store, seed, LENGTH, (each, at) =>
				Effect.asVoid(rowsAreTheFold(store, each, at)),
			),
		);
		await Effect.runPromise(
			listsAreTheRows(store, written, `seed ${seed}, its end`),
		);
		const seededFrom = memoryStore({
			facts: await Effect.runPromise(everyFact(store, written)),
		});
		await Effect.runPromise(
			rowsAreTheFold(seededFrom, written, `seed ${seed}, seeded`),
		);
	}
});

test("a write touches its entity, one on an inbox its thread, by its first id, whose open segment it moves, one on a thread none, a write giving versions as any other; each once, in id order", () => {
	const made: Write = {
		entityId: "Order:1",
		facts: [{ type: "Made" }],
		versions: { Made: 1 },
	};
	expect(
		touchedBy([
			made,
			{ entityId: "B:1/inbox" },
			{ entityId: "A:1" },
			{ entityId: "A:1/thread" },
			{ entityId: "B:1" },
			{ entityId: "C:1#2" },
			{ entityId: "C:1/inbox" },
		]),
	).toEqual({
		ids: ["A:1", "B:1", "C:1#2", "Order:1"],
		threads: ["B:1", "C:1"],
	});
});

const fact = (seq: number, payload: Fact["payload"]): Fact => ({
	entityId: "F.a:1",
	seq,
	kind: payload.type,
	payload,
	recordedAt: new Date(seq * 1_000),
	version: 1,
});

test("a held row says why it is held and at which step, its hold's reason and step as the runner records them, folded whole and moved past the hold; a guard's reason and an end's are not kept", () => {
	const started = [
		fact(1, { type: "flow_started", flow: "F.a", input: null, version: "1" }),
	];
	const hold = failureFacts(
		started,
		new Spent({ step: "turn-1-1", spent: 2, budget: 1 }),
		"w",
		0,
	).map((written, at) => fact(2 + at, written));
	const journal = [...started, ...hold];
	const whole = rowOf("F.a:1", journal, journal, []);
	const { row: moved } = advanceRow(
		rowOf("F.a:1", started, started, []),
		hold,
		[],
	);
	for (const row of [whole, moved]) {
		const { life } = readOf(row);
		expect(life.state === "held" && life.hold.payload).toEqual({
			reason: "budget",
			step: "turn-1-1",
			inbox: 0,
		});
	}
	const guarded = [
		...started,
		fact(2, {
			type: "wait_started",
			name: "ok",
			kind: "guard",
			reason: "needs a person",
			worker: "w",
		}),
	];
	expect(rowOf("F.a:1", guarded, guarded, []).fold.waits[0]?.payload).toEqual({
		name: "ok",
		kind: "guard",
	});
	const ended = [
		...journal,
		fact(journal.length + 1, {
			type: "flow_failed",
			error: "ended: budget",
			reason: "budget",
		}),
	];
	const { life } = readOf(rowOf("F.a:1", ended, ended, []));
	expect(life.state === "ended" && life.end.payload).toEqual({});
});

test("a row's fold keeps each fact in the plain form a running flow's journal holds, its time `at` in ms", () => {
	const journal = [
		fact(1, { type: "flow_started", flow: "F.a", input: null, version: "1" }),
		fact(2, { type: "wait_started", name: "go", kind: "signal", worker: "w" }),
	];
	const { fold } = rowOf("F.a:1", journal, journal, []);
	const kept = { name: "go", kind: "signal" };
	expect(fold.waits).toEqual([
		{ seq: 2, kind: "wait_started", payload: kept, at: 2_000 },
	]);
	expect(fold.waits[0]).toEqual({
		...journalFact(journal[1] as Fact),
		payload: kept,
	});
});
