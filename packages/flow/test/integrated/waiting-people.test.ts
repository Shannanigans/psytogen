import { Cause, Effect, Exit } from "effect";
import { expect, test } from "vitest";
import {
	type NewFact,
	type PeopleWait,
	type PeopleWaitsPlace,
	type PostgresStore,
	postgresStore,
	requestAt,
	WAITING_MOST,
	type WaitingFlow,
	waitingForPeople,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";
import { FLOW, history } from "../fixtures/histories.js";

const onPostgres = (
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const walked = (
	store: PostgresStore,
	flows: ReadonlyArray<WaitingFlow>,
	limit: number,
	between: Effect.Effect<unknown, unknown> = Effect.void,
) =>
	Effect.gen(function* () {
		const all: Array<PeopleWait> = [];
		let before: PeopleWaitsPlace | undefined;
		do {
			const page = yield* waitingForPeople(store, { flows, before, limit });
			expect(page.waits.length).toBeLessThanOrEqual(limit);
			all.push(...page.waits);
			before = page.next;
			yield* between;
		} while (before !== undefined);
		return all;
	});

const FLOWS: ReadonlyArray<WaitingFlow> = [
	{
		name: "Desk.order",
		waits: {
			approve: { answer: "role:editor" },
			confirm: { answer: "starter" },
			paid: { answer: "flow" },
			review: { answer: "signed-in" },
			request: { answer: "anyone" },
		},
	},
	{
		name: "Desk.helper",
		waits: {
			message: { answer: "flow" },
			end: { answer: "starter" },
			request: { answer: "flow" },
			retry: { answer: "role:admin" },
		},
	},
];

const wait = (name: string, kind = "signal", more: object = {}): NewFact => ({
	type: "wait_started",
	name,
	kind,
	...more,
	worker: "w",
});

const HELD: NewFact = {
	type: "flow_held",
	reason: "budget",
	step: "answer",
	failures: 1,
	error: "e",
	inbox: 0,
	worker: "w",
};

const opened = (may: ReadonlyArray<string>): NewFact => ({
	type: "request_opened",
	opened: {
		call: { name: "amend", input: { id: "n-1" } },
		for: "user:ada",
		may,
		why: "the person asked",
	},
});

test("every open request, wait a person answers and held instance is listed once with who may answer it, newest first, the same in pages of two as in one; a conversation idle until its next message, a delivery, a timer, a wait a flow answers and an answered request are not; a wait its flow does not state says so; one that begins between two pages is not met", async () => {
	await onPostgres((store) =>
		Effect.gen(function* () {
			const start = (
				id: string,
				flow: string,
				facts: ReadonlyArray<NewFact>,
				by: string | undefined = "user:ada",
			) =>
				store.append([
					{
						entityId: id,
						facts: [
							{
								type: "flow_started",
								flow,
								input: null,
								version: "1",
								...(by === undefined ? {} : { by }),
							},
							...facts,
						],
						after: 0,
					},
				]);
			const ask = (id: string, name: string, may: ReadonlyArray<string>) =>
				store.append([
					{ entityId: requestAt(id, name), facts: [opened(may)], after: 0 },
				]);
			yield* start("o:role", "Desk.order", [
				wait("approve", "signal", { until: 4_102_444_800_000 }),
			]);
			yield* start("o:starter", "Desk.order", [wait("confirm")]);
			yield* start(
				"o:nobody",
				"Desk.order",
				[wait("confirm")],
				"agent:helper-1",
			);
			yield* start("o:guard", "Desk.order", [
				wait("review", "guard", { reason: "over 100" }),
			]);
			yield* start("h:1", "Desk.helper", [
				wait("message", "signal", { or: ["end", "request"] }),
			]);
			yield* ask("h:1", "turn-1", ["role:editor", "user:bob"]);
			yield* ask("h:1", "turn-2", ["user:bob"]);
			yield* store.append([
				{
					entityId: requestAt("h:1", "turn-2"),
					facts: [{ type: "request_granted", by: "user:bob" }],
					after: 1,
				},
			]);
			yield* start("h:held", "Desk.helper", [wait("message"), HELD]);
			yield* start("o:held", "Desk.order", [HELD]);
			yield* start("o:own", "Desk.order", [wait("request")]);
			yield* start("o:older", "Desk.order", [wait("signoff")]);
			yield* start("u:1", "Gone.flow", [wait("approve")]);
			yield* start("u:held", "Gone.flow", [HELD]);
			yield* start("u:idle", "Gone.flow", [wait("message")]);
			yield* start("o:told", "Desk.order", [wait("paid")]);
			yield* start("o:timer", "Desk.order", [
				{ type: "wait_started", name: "approve", until: 1, worker: "w" },
			]);
			yield* start("d:1", "Desk.mail", [wait("*")]);
			yield* start("o:over", "Desk.order", [
				wait("approve"),
				{ type: "flow_failed", error: "e" },
			]);

			const whole = yield* walked(store, FLOWS, WAITING_MOST);
			expect(
				whole
					.map(({ since: _, ...each }) => each)
					.sort((a, b) => (`${a.id} ${a.kind}` < `${b.id} ${b.kind}` ? -1 : 1)),
			).toEqual([
				{
					kind: "request",
					id: "h:1",
					flow: "Desk.helper",
					may: ["role:editor", "user:bob"],
					request: requestAt("h:1", "turn-1"),
					call: { name: "amend", input: { id: "n-1" } },
					for: "user:ada",
					why: "the person asked",
				},
				{
					kind: "held",
					id: "h:held",
					flow: "Desk.helper",
					may: ["role:admin"],
					reason: "budget",
					step: "answer",
				},
				{
					kind: "guard",
					id: "o:guard",
					flow: "Desk.order",
					may: ["signed-in"],
					wait: "review",
					reason: "over 100",
				},
				{
					kind: "held",
					id: "o:held",
					flow: "Desk.order",
					may: [],
					reason: "budget",
					step: "answer",
				},
				{
					kind: "wait",
					id: "o:nobody",
					flow: "Desk.order",
					may: [],
					wait: "confirm",
				},
				{ kind: "wait", id: "o:older", flow: "Desk.order", wait: "signoff" },
				{
					kind: "wait",
					id: "o:own",
					flow: "Desk.order",
					may: ["anyone"],
					wait: "request",
				},
				{
					kind: "wait",
					id: "o:role",
					flow: "Desk.order",
					may: ["role:editor"],
					wait: "approve",
					until: new Date(4_102_444_800_000),
				},
				{
					kind: "wait",
					id: "o:starter",
					flow: "Desk.order",
					may: ["user:ada"],
					wait: "confirm",
				},
				{ kind: "wait", id: "u:1", flow: "Gone.flow", wait: "approve" },
				{
					kind: "held",
					id: "u:held",
					flow: "Gone.flow",
					reason: "budget",
					step: "answer",
				},
			]);
			const times = whole.map(({ since }) => since.getTime());
			expect(times).toEqual([...times].sort((a, b) => b - a));

			let n = 0;
			const later = Effect.suspend(() => {
				n += 1;
				return Effect.andThen(
					start(`o:later-${n}`, "Desk.order", [wait("approve")]),
					ask("h:1", `later-${n}`, ["user:bob"]),
				);
			});
			expect(yield* walked(store, FLOWS, 2, later)).toEqual(whole);

			yield* ask("h:1", "turn-3", ["user:bob"]);
			yield* ask("h:1", "turn-4", ["user:bob"]);
			const newest = yield* walked(store, FLOWS, WAITING_MOST);
			expect(newest.slice(0, 2).map(({ kind }) => kind)).toEqual([
				"request",
				"request",
			]);
			expect(yield* walked(store, FLOWS, 2)).toEqual(newest);
			const over = yield* Effect.exit(
				waitingForPeople(store, { flows: FLOWS, limit: WAITING_MOST + 1 }),
			);
			expect(Exit.isFailure(over) && String(Cause.squash(over.cause))).toBe(
				"Error: waitingForPeople: the limit 101 is over 100, the most of a page; next: give at most 100, and go on from next",
			);
		}),
	);
});

test("over seeded histories the instances listed are those whose own lifecycle is held, or waiting on a signal or a guard no flow answers, since the fact that says so", async () => {
	await onPostgres((store) =>
		Effect.gen(function* () {
			for (let seed = 1; seed <= 40; seed += 1) {
				yield* history(store, seed, 30, () => Effect.void);
			}
			const ids = yield* store.sql<{
				readonly id: string;
			}>`SELECT id FROM instances`;
			const rows = yield* store.rows(ids.map(({ id }) => id));
			const expected = rows.flatMap(({ id, life }) => {
				if (life.state === "held") {
					return [[id, "held", life.hold.recordedAt.getTime()]];
				}
				if (life.state !== "waiting") return [];
				const { name, kind } = life.wait.payload;
				return name === "b" || (kind !== "signal" && kind !== "guard")
					? []
					: [
							[
								id,
								kind === "guard" ? "guard" : "wait",
								life.wait.recordedAt.getTime(),
							],
						];
			});
			const kinds = new Set(expected.map(([, kind]) => kind));
			expect([...kinds].sort()).toEqual(["guard", "held", "wait"]);
			const listed = yield* walked(
				store,
				[
					{
						name: FLOW,
						waits: { a: { answer: "anyone" }, b: { answer: "flow" } },
					},
				],
				3,
			);
			const byId = (a: ReadonlyArray<unknown>, b: ReadonlyArray<unknown>) =>
				String(a[0]) < String(b[0]) ? -1 : 1;
			expect(
				listed
					.map(({ id, kind, since }) => [id, kind, since.getTime()])
					.sort(byId),
			).toEqual(expected.sort(byId));
		}),
	);
}, 60_000);
