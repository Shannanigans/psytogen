import {
	flowOn,
	type PostgresStore,
	postgresStore,
	replay,
	runFlow,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { testDeps } from "../../src/modules/Waitlist/deps.ts";
import { entityId } from "../../src/modules/Waitlist/facts.ts";
import { definition } from "../../src/modules/Waitlist/flows/join.ts";
import { joinStart } from "../../src/modules/Waitlist/services/joinStart.ts";
import { leave } from "../../src/modules/Waitlist/services/leave.ts";
import { useFlowStore, useFlows } from "../../src/providers/offers/offers.ts";
import { callerOn } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const flow = definition(testDeps());

const visitor = () => callerOn("trpc", undefined);

const entry = (n: number) => n.toString(16).padStart(32, "0");

type Site = {
	readonly press: (n: number, email: string) => Promise<unknown>;
	readonly off: (email: string) => Promise<unknown>;
	readonly work: (n: number) => Promise<unknown>;
	readonly kinds: (id: string) => Promise<string[]>;
	readonly rows: () => Promise<readonly unknown[]>;
	readonly found: (text: string) => Promise<readonly string[]>;
	readonly store: PostgresStore;
};

function onSite(use: (site: Site) => Promise<void>): Promise<void> {
	return withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.flatMap(postgresStore(url), (store) =>
					Effect.promise(async () => {
						const run = Effect.runPromise;
						useFlows([flow]);
						useFlowStore(store);
						try {
							await use({
								store,
								press: (n, email) =>
									run(
										runService(
											joinStart,
											{ id: entry(n), email },
											visitor(),
											store,
										),
									),
								off: (email) =>
									run(runService(leave, { email }, visitor(), store)),
								work: (n) =>
									run(
										runFlow(flow, {
											store,
											id: flowOn(flow.name, entry(n)),
											input: { id: entry(n) },
											worker: "test",
										}),
									),
								kinds: async (id) =>
									(await run(store.load(id))).map(({ kind }) => kind),
								rows: () =>
									run(
										store.sql`SELECT id, email, address FROM "address" ORDER BY id`,
									),
								found: async (text) => {
									const names = await run(
										store.sql<{
											name: string;
										}>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
									);
									const holding = [];
									for (const { name } of names) {
										const [held] = await run(
											store.sql<{
												n: number;
											}>`SELECT count(*)::int AS n FROM ${store.sql(name)} AS t WHERE strpos(lower(t::text), ${text}) > 0`,
										);
										if ((held?.n ?? 0) > 0) holding.push(name);
									}
									return holding.sort();
								},
							});
						} finally {
							useFlowStore(undefined);
							useFlows(undefined);
						}
					}),
				),
			),
		),
	);
}

const ADA = "ada@example.org";
const JOURNAL = [
	"flow_started",
	"step_started",
	"step_completed",
	"flow_completed",
];

test("an address joined is one row, as typed and normalised, and no other table holds it; its entry has one fact, and the journal replays", () =>
	onSite(async ({ press, work, kinds, rows, found, store }) => {
		await press(1, " Ada@Example.org ");
		expect(await work(1)).toEqual({ joined: true });
		expect(await rows()).toEqual([
			{ id: entry(1), email: "Ada@Example.org", address: ADA },
		]);
		expect(await found(ADA)).toEqual(["address"]);
		expect(await kinds(entityId(entry(1)))).toEqual(["WaitlistJoined"]);
		expect(await kinds(flowOn(flow.name, entry(1)))).toEqual(JOURNAL);
		await work(1);
		expect(await kinds(entityId(entry(1)))).toEqual(["WaitlistJoined"]);
		const replayed = await Effect.runPromise(
			replay(flow, { store, id: flowOn(flow.name, entry(1)) }),
		);
		expect(replayed.divergence).toBeUndefined();
	}));

test("an address on the list pressed again, in any capitals, or twice at once, keeps one row, and is answered and journalled as a new one is", () =>
	onSite(async ({ press, work, kinds, rows }) => {
		const answers = await Promise.all([press(1, ADA), press(2, ADA)]);
		answers.push(
			await press(3, "ADA@example.ORG"),
			await press(4, "b@example.org"),
		);
		expect(answers).toEqual(
			[1, 2, 3, 4].map((n) => ({
				id: flowOn(flow.name, entry(n)),
				started: true,
			})),
		);
		expect(await rows()).toHaveLength(2);
		for (const n of [1, 2, 3, 4]) {
			expect(await work(n)).toEqual({ joined: true });
			expect(await kinds(flowOn(flow.name, entry(n)))).toEqual(JOURNAL);
		}
		const joined = await Promise.all(
			[1, 2, 3, 4].map((n) => kinds(entityId(entry(n)))),
		);
		expect(joined.flat()).toEqual(["WaitlistJoined", "WaitlistJoined"]);
	}));

test("an address taken off, in any capitals, is in no table, another's stays, one that was never on the list is answered alike, and it may join again", () =>
	onSite(async ({ press, off, work, rows, found }) => {
		await press(1, "Ada@Example.org");
		await press(2, "bob@example.org");
		await work(1);
		await work(2);
		const held = await off(" ADA@example.org ");
		expect(held).toEqual({ left: true });
		expect(await off(ADA)).toEqual(held);
		expect(await off("never@example.org")).toEqual(held);
		expect(await found(ADA)).toEqual([]);
		expect(await found("never@example.org")).toEqual([]);
		expect(await rows()).toMatchObject([{ address: "bob@example.org" }]);
		await press(3, ADA);
		await work(3);
		expect(await rows()).toMatchObject([
			{ address: "bob@example.org" },
			{ id: entry(3), address: ADA },
		]);
	}));

test("an address taken off before its flow has run is in no table, and the flow completes and records no entry", () =>
	onSite(async ({ press, off, work, kinds, found }) => {
		await press(1, ADA);
		await off(ADA);
		expect(await found(ADA)).toEqual([]);
		expect(await work(1)).toEqual({ joined: true });
		expect(await kinds(entityId(entry(1)))).toEqual([]);
		expect(await kinds(flowOn(flow.name, entry(1)))).toEqual(JOURNAL);
	}));

test("an address joined and taken off at one moment, ten times, is a row or nowhere, and never in another table", () =>
	onSite(async ({ press, off, work, found }) => {
		for (let n = 1; n <= 10; n += 1) {
			await Promise.all([press(n, ADA), off(ADA)]);
			await Promise.all([work(n), off(ADA)]);
			expect(await found(ADA)).toEqual([]);
		}
	}));
