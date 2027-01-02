import { Cause, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { requestAt } from "./id.js";
import { memoryStore } from "./memory.js";
import {
	ANSWERABLE,
	movedRequests,
	projectOpenRequest,
	REQUEST_MOVES,
	type RequestFactKind,
	type RequestState,
	requestOf,
	WAITING_COUNT_MOST,
	WAITING_MOST,
	type WaitingPerson,
	waitingOf,
} from "./request.js";
import type { Fact, NewFact, Store } from "./store.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const FLOW = "Agent.kind:c-1";

const CALL = { name: "amend", input: { id: "n-1" } };

const factOf = (kind: RequestFactKind, may: ReadonlyArray<string>): NewFact =>
	kind === "request_opened"
		? {
				type: kind,
				opened: { call: CALL, for: "user:ada", may, why: "the person asked" },
			}
		: kind === "request_notified"
			? { type: kind, to: ["user:bob"] }
			: { type: kind, by: "user:dan" };

const move = (
	store: Store,
	request: string,
	kind: RequestFactKind,
	may: ReadonlyArray<string> = ["role:editor", "user:bob"],
) =>
	run(
		Effect.flatMap(store.highest(request), (after) =>
			store.append([{ entityId: request, facts: [factOf(kind, may)], after }]),
		),
	);

const listed = (store: Store, person: WaitingPerson, before?: string) =>
	run(
		store.waitingFor({
			person,
			before: before === undefined ? undefined : { request: before },
			limit: WAITING_MOST,
		}),
	).then((page) => page.map((each) => each.request));

const BOB = { id: "bob", role: "editor" } as const;

const pathTo = (state: RequestState | null): ReadonlyArray<RequestFactKind> => {
	const paths = new Map<RequestState | null, ReadonlyArray<RequestFactKind>>([
		[null, []],
	]);
	for (let found = true; found; ) {
		found = false;
		for (const [kind, { from, to }] of Object.entries(REQUEST_MOVES) as Array<
			[RequestFactKind, (typeof REQUEST_MOVES)[RequestFactKind]]
		>) {
			const before = from.find((each) => paths.has(each));
			if (before === undefined || paths.has(to)) continue;
			paths.set(to, [...(paths.get(before) ?? []), kind]);
			found = true;
		}
	}
	const path = paths.get(state);
	if (path === undefined) throw new Error(`no move reaches ${state}`);
	return path;
};

const factsOf = (store: Store, ids: ReadonlyArray<string>) =>
	run(Effect.forEach(ids, (id) => store.load(id))).then(
		(each): ReadonlyArray<Fact> => each.flat(),
	);

describe("what waits for a person: the requests an answer may still move whose rule names them", () => {
	it("lists each request once whose rule names the person by id or by role, newest first, with its flow, call, for whom, why, since and whether they were notified; nobody else sees it; an answer, a decline and a withdrawal each take it off every list, a notify keeps it", async () => {
		const store = memoryStore();
		const [a, b, c, d] = ["a", "b", "c", "d"].map((name) =>
			requestAt(FLOW, name),
		) as [string, string, string, string];
		await move(store, a, "request_opened", ["role:editor"]);
		await move(store, b, "request_opened", ["user:bob", "role:editor"]);
		await move(store, c, "request_opened", ["user:bob"]);
		await move(store, d, "request_opened", ["role:admin"]);
		await move(store, b, "request_notified");
		expect(await listed(store, BOB)).toEqual([c, b, a]);
		const [first] = await run(store.waitingFor({ person: BOB, limit: 1 }));
		expect(first).toMatchObject({
			request: c,
			flow: FLOW,
			call: CALL,
			for: "user:ada",
			why: "the person asked",
			notified: false,
		});
		expect(first?.since).toBeInstanceOf(Date);
		expect(
			(await run(store.waitingFor({ person: BOB, limit: 3 })))[1]?.notified,
		).toBe(true);
		expect(await listed(store, { id: "eve", role: "editor" })).toEqual([b, a]);
		expect(await listed(store, { id: "bob" })).toEqual([c, b]);
		expect(await listed(store, { id: "eve", role: null })).toEqual([]);
		expect(await run(store.waitingCount({ person: BOB, limit: 2 }))).toEqual({
			count: 2,
			more: true,
		});
		await move(store, a, "request_granted");
		await move(store, b, "request_declined");
		await move(store, c, "request_withdrawn");
		expect(await listed(store, BOB)).toEqual([]);
		expect(await listed(store, { id: "ann", role: "admin" })).toEqual([d]);
		expect(await run(store.waitingCount({ person: BOB, limit: 2 }))).toEqual({
			count: 0,
			more: false,
		});
	});

	it("pages by the last request of the page before, which may since have been answered; a before naming no request answers none", async () => {
		const store = memoryStore();
		const ids = [0, 1, 2, 3, 4].map((n) => requestAt(FLOW, `r${n}`));
		for (const id of ids) await move(store, id, "request_opened");
		const page = (before?: string) =>
			run(
				store.waitingFor({
					person: BOB,
					before: before === undefined ? undefined : { request: before },
					limit: 2,
				}),
			).then((each) => each.map((one) => one.request));
		expect(await page()).toEqual([ids[4], ids[3]]);
		await move(store, ids[3] as string, "request_granted");
		expect(await page(ids[3])).toEqual([ids[2], ids[1]]);
		expect(await page(ids[1])).toEqual([ids[0]]);
		expect(await page(requestAt(FLOW, "none"))).toEqual([]);
	});

	it("a before naming a request whose rule names neither the person nor their role answers as one naming no request, open or answered", async () => {
		const store = memoryStore();
		const [a0, m0, m1, theirs, m2] = ["a0", "m0", "m1", "theirs", "m2"].map(
			(name) => requestAt(FLOW, name),
		) as [string, string, string, string, string];
		const ANN = { id: "ann" };
		const EVE = { id: "eve", role: "admin" };
		await move(store, a0, "request_opened", ["user:ann", "role:admin"]);
		await move(store, m0, "request_opened");
		await move(store, m1, "request_opened");
		await move(store, theirs, "request_opened", ["user:ann", "role:admin"]);
		await move(store, m2, "request_opened");
		const none = await listed(store, BOB, requestAt(FLOW, "none"));
		expect(none).toEqual([]);
		expect(await listed(store, BOB, theirs)).toEqual(none);
		expect(await listed(store, { id: "bob" }, theirs)).toEqual(none);
		expect(await listed(store, EVE, m2)).toEqual(none);
		expect(await listed(store, ANN, theirs)).toEqual([a0]);
		expect(await listed(store, EVE, theirs)).toEqual([a0]);
		expect(await listed(store, { id: "eve" }, theirs)).toEqual(none);
		expect(await listed(store, EVE)).toEqual([theirs, a0]);
		await move(store, theirs, "request_granted");
		expect(await listed(store, ANN, theirs)).toEqual([a0]);
		expect(await listed(store, EVE, theirs)).toEqual([a0]);
		expect(await listed(store, BOB, theirs)).toEqual(none);
		expect(await listed(store, BOB, m2)).toEqual([m1, m0]);
		await move(store, m1, "request_granted");
		expect(await listed(store, BOB, m1)).toEqual([m0]);
	});

	it("the fold of one request answers only a person its rule names, whatever row led to it", async () => {
		const store = memoryStore();
		const id = requestAt(FLOW, "r");
		await move(store, id, "request_opened");
		const facts = await run(store.load(id));
		expect(waitingOf(id, facts, BOB)?.request).toBe(id);
		expect(waitingOf(id, facts, { id: "eve", role: "admin" })).toBeUndefined();
	});

	it("dies on a person with no id and on a limit that is no whole number from 1 to its most", async () => {
		const store = memoryStore();
		const died = async (effect: Effect.Effect<unknown, unknown>) => {
			const exit = await Effect.runPromiseExit(effect);
			return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "succeeded";
		};
		expect(
			await died(store.waitingFor({ person: { id: "" }, limit: 1 })),
		).toContain("waitingFor: the person has no id");
		expect(await died(store.waitingFor({ person: BOB, limit: 0 }))).toContain(
			"waitingFor: the limit 0 is no whole number of at least 1",
		);
		expect(
			await died(store.waitingFor({ person: BOB, limit: WAITING_MOST + 1 })),
		).toContain(
			`waitingFor: the limit ${WAITING_MOST + 1} is over ${WAITING_MOST}`,
		);
		expect(
			await died(store.waitingFor({ person: BOB, limit: WAITING_MOST })),
		).toBe("succeeded");
		expect(
			await died(
				store.waitingCount({ person: BOB, limit: WAITING_COUNT_MOST + 1 }),
			),
		).toContain(
			`waitingCount: the limit ${WAITING_COUNT_MOST + 1} is over ${WAITING_COUNT_MOST}`,
		);
	});

	it("the open requests projection: after every move of REQUEST_MOVES from each state it follows, the rows are the rule's addresses exactly when requestOf leaves the request in a state an answer moves from, else none; an append skips a request only for a move that cannot change them; a history the fold refuses throws", () => {
		expect([...ANSWERABLE]).toEqual(["open"]);
		const may = ["role:editor", "user:bob", "user:bob", "team:x"];
		const request = requestAt(FLOW, "p");
		for (const [kind, { from }] of Object.entries(REQUEST_MOVES) as Array<
			[RequestFactKind, (typeof REQUEST_MOVES)[RequestFactKind]]
		>) {
			for (const state of from) {
				const facts = [...pathTo(state), kind].map((each, at) => ({
					seq: at + 1,
					payload: factOf(each, may),
				}));
				const read = requestOf(facts);
				const rows = projectOpenRequest(facts);
				expect(rows, `${kind} from ${state}`).toEqual(
					read !== undefined && ANSWERABLE.has(read.state)
						? ["role:editor", "user:bob"]
						: [],
				);
				if (movedRequests([{ entityId: request, kind }]).length === 0) {
					expect(rows, `${kind} skipped from ${state}`).toEqual(
						projectOpenRequest(facts.slice(0, -1)),
					);
				}
			}
		}
		expect(
			movedRequests(
				(Object.keys(REQUEST_MOVES) as Array<RequestFactKind>).map((kind) => ({
					entityId: requestAt(FLOW, kind),
					kind,
				})),
			),
		).toEqual(
			[
				"request_opened",
				"request_granted",
				"request_declined",
				"request_withdrawn",
			].map((kind) => requestAt(FLOW, kind)),
		);
		expect(() =>
			projectOpenRequest([
				{ seq: 1, payload: factOf("request_opened", may) },
				{ seq: 2, payload: { type: "request_escalated" } },
			]),
		).toThrow("a request records request_escalated, no move of a request");
		expect(() =>
			projectOpenRequest(
				(["request_opened", "request_granted", "request_granted"] as const).map(
					(kind, at) => ({ seq: at + 1, payload: factOf(kind, may) }),
				),
			),
		).toThrow("a request granted records request_granted, which follows open");
	});

	it("rebuildOpenRequests projects the memory store's read model again from its facts alone: the rows it answers, and every list and count the same as the appends kept", async () => {
		const store = memoryStore();
		const ids = ["a", "b", "c", "d"].map((name) => requestAt(FLOW, name));
		for (const id of ids) await move(store, id, "request_opened");
		await move(store, ids[1] as string, "request_notified");
		await move(store, ids[2] as string, "request_granted");
		const people = [BOB, { id: "bob" }, { id: "eve", role: "editor" }];
		const seen = () =>
			Promise.all(
				people.map(async (person) => [
					await listed(store, person),
					await run(store.waitingCount({ person, limit: 2 })),
				]),
			);
		const kept = await seen();
		expect(await run(store.rebuildOpenRequests)).toBe(3 * 2);
		expect(await seen()).toEqual(kept);
		expect(await listed(store, BOB)).toEqual([ids[3], ids[1], ids[0]]);
	});

	it("every move of REQUEST_MOVES, from each state it follows, leaves the request listed exactly when its state is one an answer moves from, and a store rebuilt from the same facts lists the same", async () => {
		const store = memoryStore();
		const ids: Array<string> = [];
		const cases = (
			Object.entries(REQUEST_MOVES) as Array<
				[RequestFactKind, (typeof REQUEST_MOVES)[RequestFactKind]]
			>
		).flatMap(([kind, { from, to }]) =>
			from.map((state) => ({ kind, state, to })),
		);
		expect(cases.length).toBeGreaterThan(Object.keys(REQUEST_MOVES).length);
		for (const [n, { kind, state, to }] of cases.entries()) {
			const id = requestAt(FLOW, `m${n}`);
			ids.push(id);
			for (const each of pathTo(state)) await move(store, id, each);
			await move(store, id, kind);
			expect(
				(await listed(store, BOB)).includes(id),
				`${kind} from ${state}`,
			).toBe(ANSWERABLE.has(to));
		}
		const rebuilt = memoryStore({ facts: await factsOf(store, ids) });
		for (const person of [BOB, { id: "bob" }, { id: "eve", role: "editor" }]) {
			expect(await listed(rebuilt, person)).toEqual(
				await listed(store, person),
			);
		}
	});
});
