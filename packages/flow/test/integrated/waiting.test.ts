import { Effect, Fiber } from "effect";
import { expect, test } from "vitest";
import {
	memoryStore,
	type NewFact,
	type PostgresStore,
	postgresStore,
	REQUEST_MOVES,
	requestAt,
	rewind,
	type Store,
	type WaitingPerson,
} from "../../src/index.js";
import type { RequestFactKind, RequestState } from "../../src/request.js";
import { waitingOn } from "../../src/store.js";
import { withTestDatabase } from "../database.js";

const FLOW = "Agent.kind:c-1";

const factOf = (kind: RequestFactKind, may: ReadonlyArray<string>): NewFact =>
	kind === "request_opened"
		? {
				type: kind,
				opened: {
					call: { name: "amend", input: { id: "n-1" } },
					for: "user:ada",
					may,
					why: "the person asked",
				},
			}
		: kind === "request_notified"
			? { type: kind, to: ["user:bob"] }
			: { type: kind, by: "user:dan" };

const MAY = ["role:editor", "user:bob"];

const moves = (
	store: Store,
	each: ReadonlyArray<
		readonly [string, RequestFactKind, ReadonlyArray<string>?]
	>,
) =>
	Effect.gen(function* () {
		const writes = [];
		for (const [name, kind, may] of each) {
			const request = requestAt(FLOW, name);
			writes.push({
				entityId: request,
				facts: [factOf(kind, may ?? MAY)],
				after: yield* store.highest(request),
			});
		}
		yield* store.append(writes);
	});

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
	return paths.get(state) ?? [];
};

const PEOPLE: ReadonlyArray<WaitingPerson> = [
	{ id: "bob", role: "editor" },
	{ id: "bob" },
	{ id: "eve", role: "editor" },
	{ id: "ann", role: "admin" },
];

const seen = (store: Store) =>
	Effect.forEach(PEOPLE, (person) =>
		Effect.gen(function* () {
			const walked = [];
			let before: string | undefined;
			for (;;) {
				const page = yield* store.waitingFor({
					person,
					before: before === undefined ? undefined : { request: before },
					limit: 2,
				});
				walked.push(...page.map(({ since: _, ...rest }) => rest));
				if (page.length < 2) break;
				before = page.at(-1)?.request;
			}
			return {
				walked,
				counted: yield* store.waitingCount({ person, limit: 2 }),
			};
		}),
	);

const rowsOf = (store: PostgresStore) =>
	store.sql<{
		readonly address: string;
		readonly request: string;
	}>`SELECT w.address, f.entity_id AS request FROM open_requests AS w
		JOIN facts AS f ON f.id = w.opened ORDER BY w.address, f.entity_id COLLATE "C"`;

test("on Postgres and in memory one course of every move from every state it follows, and a rewind of an answered request, lists, pages and counts the same after each append; each store's rebuildOpenRequests projects from the facts alone what its appends kept, Postgres's rows over them or over none; a before naming an entity that is no request answers none on both", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const postgres = yield* postgresStore(url);
					yield* postgres.setup;
					const memory = memoryStore();
					const course: Array<
						ReadonlyArray<
							readonly [string, RequestFactKind, ReadonlyArray<string>?]
						>
					> = [
						[["a", "request_opened", ["role:editor"]]],
						[["b", "request_opened", ["user:bob", "role:editor"]]],
						[
							["c", "request_opened", ["user:bob"]],
							["d", "request_opened", ["role:admin"]],
						],
						[["b", "request_notified"]],
						[["a", "request_granted"]],
					];
					for (const [n, [kind, { from }]] of Object.entries(
						REQUEST_MOVES,
					).entries()) {
						for (const state of from) {
							const name = `m${n}-${state}`;
							for (const each of pathTo(state)) course.push([[name, each]]);
							course.push([[name, kind as RequestFactKind]]);
						}
					}
					course.push(
						[["b", "request_declined"]],
						[["c", "request_withdrawn"]],
					);
					for (const each of course) {
						yield* moves(postgres, each);
						yield* moves(memory, each);
						expect(yield* seen(postgres), JSON.stringify(each)).toEqual(
							yield* seen(memory),
						);
					}
					for (const store of [postgres, memory]) {
						yield* rewind(store, requestAt(FLOW, "a"), 1);
					}
					const listed = yield* seen(memory);
					expect(yield* seen(postgres)).toEqual(listed);
					expect(JSON.stringify(listed)).toContain(requestAt(FLOW, "a"));
					const kept = yield* rowsOf(postgres);
					expect(kept.length).toBeGreaterThan(0);
					expect(yield* postgres.rebuildOpenRequests).toBe(kept.length);
					expect(yield* memory.rebuildOpenRequests).toBe(kept.length);
					expect(yield* rowsOf(postgres)).toEqual(kept);
					expect(yield* seen(memory)).toEqual(listed);
					yield* postgres.sql`DELETE FROM open_requests`;
					expect(yield* rowsOf(postgres)).toEqual([]);
					yield* postgres.rebuildOpenRequests;
					expect(yield* rowsOf(postgres)).toEqual(kept);
					expect(yield* seen(postgres)).toEqual(listed);
					for (const store of [postgres, memory]) {
						yield* store.append([
							{ entityId: "Note:n-1", facts: [{ type: "noted" }], after: 0 },
						]);
						expect(
							yield* store.waitingFor({
								person: { id: "bob", role: "editor" },
								before: { request: "Note:n-1" },
								limit: 2,
							}),
						).toEqual([]);
					}
				}),
			),
		),
	);
});

test("on Postgres and in memory a before naming a request whose rule as it opened names neither the person nor their role, or is no list, answers as one naming no request, open or answered; their own or their role's, answered between pages, still pages", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const postgres = yield* postgresStore(url);
					yield* postgres.setup;
					for (const store of [postgres, memoryStore()]) {
						yield* moves(store, [
							["a0", "request_opened", ["user:ann", "role:admin"]],
						]);
						yield* moves(store, [["m0", "request_opened"]]);
						yield* moves(store, [["m1", "request_opened"]]);
						yield* moves(store, [
							["theirs", "request_opened", ["user:ann", "role:admin"]],
						]);
						yield* moves(store, [["m2", "request_opened"]]);
						for (const [name, may] of [
							["listed", "user:bob"],
							["keyed", { "user:bob": true }],
						] as const) {
							yield* store.append([
								{
									entityId: requestAt(FLOW, name),
									facts: [
										{
											type: "request_opened",
											opened: {
												call: { name: "amend", input: {} },
												for: "user:ada",
												may,
												why: "asked",
											},
										},
									],
									after: 0,
								},
							]);
						}
						const page = (person: WaitingPerson, before: string) =>
							store
								.waitingFor({
									person,
									before: { request: requestAt(FLOW, before) },
									limit: 10,
								})
								.pipe(Effect.map((each) => each.map((one) => one.request)));
						const bob = { id: "bob", role: "editor" };
						const none = yield* page(bob, "none");
						expect(none).toEqual([]);
						expect(yield* page(bob, "theirs")).toEqual(none);
						expect(yield* page({ id: "eve", role: "admin" }, "m2")).toEqual(
							none,
						);
						expect(yield* page(bob, "listed")).toEqual(none);
						expect(yield* page(bob, "keyed")).toEqual(none);
						expect(yield* page({ id: "ann" }, "theirs")).toEqual([
							requestAt(FLOW, "a0"),
						]);
						const eve = { id: "eve", role: "admin" };
						expect(yield* page(eve, "theirs")).toEqual([requestAt(FLOW, "a0")]);
						expect(yield* page({ id: "eve" }, "theirs")).toEqual(none);
						yield* moves(store, [
							["theirs", "request_granted"],
							["m1", "request_granted"],
						]);
						expect(yield* page(bob, "theirs")).toEqual(none);
						expect(yield* page({ id: "ann" }, "theirs")).toEqual([
							requestAt(FLOW, "a0"),
						]);
						expect(yield* page(eve, "theirs")).toEqual([requestAt(FLOW, "a0")]);
						expect(yield* page(bob, "m1")).toEqual([requestAt(FLOW, "m0")]);
					}
				}),
			),
		),
	);
});

interface PlanNode {
	readonly "Node Type": string;
	readonly "Relation Name"?: string;
	readonly "Index Name"?: string;
	readonly "Parent Relationship"?: string;
	readonly "Rows Removed by Filter"?: number;
	readonly "Actual Rows": number;
	readonly "Actual Loops": number;
	readonly Plans?: ReadonlyArray<PlanNode>;
}
const planNodes = (node: PlanNode): ReadonlyArray<PlanNode> => [
	node,
	...(node.Plans ?? []).flatMap(planNodes),
];

test("a page of what waits for a person reads open_requests' primary key to its limit an address, never the facts table whole nor a request nobody may answer now: 2,000 answered requests to the role and 2,000 open to another beside 3 open to it; a page under a cursor reads no table whole, the cursor's opening by an index", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const { sql } = store;
					yield* sql.unsafe(`INSERT INTO facts (entity_id, seq, kind, payload)
						SELECT 'request:${FLOW}/r' || k, 1, 'request_opened', jsonb_build_object('type', 'request_opened',
							'opened', jsonb_build_object('call', jsonb_build_object('name', 'amend', 'input', '{}'::jsonb),
								'for', 'user:ada', 'may', jsonb_build_array(CASE WHEN k <= 2003 THEN 'role:admin' ELSE 'role:other' END), 'why', 'asked'))
						FROM generate_series(1, 4003) AS k`);
					yield* sql.unsafe(`INSERT INTO facts (entity_id, seq, kind, payload)
						SELECT 'request:${FLOW}/r' || k, 2, 'request_granted', jsonb_build_object('type', 'request_granted', 'by', 'user:x')
						FROM generate_series(1, 2000) AS k`);
					expect(yield* store.rebuildOpenRequests).toBe(2003);
					yield* sql.unsafe("ANALYZE");
					const issued: Array<readonly [string, ReadonlyArray<unknown>]> = [];
					const watched = new Proxy(sql, {
						apply: (target, self, args) => {
							const statement = Reflect.apply(target, self, args);
							issued.push(statement.compile());
							return statement;
						},
					});
					const person = { id: "ann", role: "admin" };
					const page = yield* waitingOn(watched, { person, limit: 2 });
					expect(page.map((each) => each.request)).toEqual([
						requestAt(FLOW, "r2003"),
						requestAt(FLOW, "r2002"),
					]);
					const [text, params] = issued.at(-1) ?? ["", []];
					const explained = yield* sql.unsafe<{
						readonly "QUERY PLAN": ReadonlyArray<{ readonly Plan: PlanNode }>;
					}>(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, params);
					const scans = explained
						.flatMap((row) => row["QUERY PLAN"])
						.flatMap(({ Plan }) => planNodes(Plan))
						.filter((node) => node["Relation Name"] !== undefined);
					expect(
						scans.filter((node) => node["Node Type"] === "Seq Scan"),
					).toEqual([]);
					const kept = scans.filter(
						(node) => node["Relation Name"] === "open_requests",
					);
					expect(kept.map((node) => node["Index Name"])).toEqual([
						"open_requests_pkey",
						"open_requests_pkey",
					]);
					expect(
						kept.reduce(
							(sum, node) => sum + node["Actual Rows"] * node["Actual Loops"],
							0,
						),
					).toBeLessThanOrEqual(2 * 2);
					const after = yield* waitingOn(watched, {
						person,
						before: { request: requestAt(FLOW, "r2003") },
						limit: 2,
					});
					expect(after.map((each) => each.request)).toEqual([
						requestAt(FLOW, "r2002"),
						requestAt(FLOW, "r2001"),
					]);
					const [paged, pagedParams] = issued.at(-1) ?? ["", []];
					const read = (yield* sql.unsafe<{
						readonly "QUERY PLAN": ReadonlyArray<{ readonly Plan: PlanNode }>;
					}>(`EXPLAIN (ANALYZE, FORMAT JSON) ${paged}`, pagedParams))
						.flatMap((row) => row["QUERY PLAN"])
						.flatMap(({ Plan }) => planNodes(Plan))
						.filter((node) => node["Relation Name"] !== undefined);
					expect(
						read.filter((node) => node["Node Type"] === "Seq Scan"),
					).toEqual([]);
					const opening = read.filter(
						(node) =>
							node["Relation Name"] === "facts" &&
							node["Parent Relationship"] === "InitPlan",
					);
					expect(opening.length).toBe(2);
					for (const node of opening) {
						expect(node["Index Name"]).toBeDefined();
						expect(
							node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0),
						).toBeLessThanOrEqual(1);
					}
				}),
			),
		),
	);
});

test("an answer appended while rebuildOpenRequests runs waits for it and takes its request off what it wrote: 50,000 requests rebuilt, the last of them granted once the rebuild is seen reading", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const { sql } = store;
					yield* sql.unsafe(`INSERT INTO facts (entity_id, seq, kind, payload)
						SELECT 'request:${FLOW}/r' || lpad(k::text, 5, '0'), 1, 'request_opened', jsonb_build_object('type', 'request_opened',
							'opened', jsonb_build_object('call', jsonb_build_object('name', 'amend', 'input', '{}'::jsonb),
								'for', 'user:ada', 'may', jsonb_build_array('role:editor'), 'why', 'asked'))
						FROM generate_series(0, 49999) AS k`);
					expect(yield* store.rebuildOpenRequests).toBe(50_000);
					const last = requestAt(FLOW, "r49999");
					const rebuilding = yield* Effect.forkChild(store.rebuildOpenRequests);
					for (let tries = 0; ; tries++) {
						const [seen] = yield* sql<{
							readonly reading: number;
						}>`SELECT count(*)::int AS reading
							FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()
							AND state <> 'idle' AND query LIKE '%WITH batch AS%'`;
						if ((seen?.reading ?? 0) > 0) break;
						expect(tries, "the rebuild seen reading").toBeLessThan(5_000);
					}
					yield* store.append([
						{
							entityId: last,
							facts: [factOf("request_granted", MAY)],
							after: 1,
						},
					]);
					expect(yield* Fiber.join(rebuilding)).toBe(50_000);
					const [kept] = yield* sql<{
						readonly rows: number;
						readonly last: number;
					}>`SELECT count(*)::int AS rows, count(*) FILTER (WHERE f.entity_id = ${last})::int AS last
						FROM open_requests AS w JOIN facts AS f ON f.id = w.opened`;
					expect(kept).toEqual({ rows: 49_999, last: 0 });
					expect(yield* store.rebuildOpenRequests).toBe(49_999);
				}),
			),
		),
	);
}, 60_000);
