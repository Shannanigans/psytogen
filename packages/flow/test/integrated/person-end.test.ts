import { Deferred, Effect, Fiber, Schema } from "effect";
import { expect, test } from "vitest";
import {
	agentTool,
	answerRequest,
	CallerRead,
	continueAs,
	endPersonStreams,
	eraseStream,
	exclusive,
	flow,
	inboxOf,
	type MarkedFacts,
	offer,
	openRequest,
	PERSON_PAGE,
	type PostgresStore,
	personStreams,
	postgresStore,
	REQUEST_WAIT,
	requestAt,
	requestOf,
	runFlow,
	runGranted,
	runService,
	service,
	signal,
	stage,
	step,
} from "../../src/index.js";
import { marksOf, person, personal } from "../../src/personal.js";
import { withTestDatabase } from "../database.js";

const Fact = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("Opened"),
		by: person(Schema.String),
		text: personal(Schema.String),
	}),
	Schema.Struct({
		type: Schema.Literal("Said"),
		text: personal(Schema.String),
	}),
]);
const FACTS: ReadonlyArray<MarkedFacts> = [
	{ Fact, marks: marksOf(Fact), versions: {}, upcast: {} },
];

const ran: string[] = [];
const amend = service({
	name: "amend",
	description: "Amends a note.",
	input: Schema.Struct({ text: Schema.String }),
	run: ({ text }) =>
		Effect.gen(function* () {
			ran.push(text);
			yield* stage({ entityId: "Note:n", facts: [{ type: "Noted" }] });
			return { said: text };
		}),
});
const TOOLS = [agentTool(amend, undefined, { approval: true })];

const answer = service({
	name: "answer",
	description: "Grants a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String }),
	run: ({ request }) => answerRequest(request, { granted: true }),
});

const said = Schema.Struct({ text: personal(Schema.String) });
const asking = offer(
	flow(
		"Note.ask",
		(
			{ asks, says }: { readonly asks: boolean; readonly says: boolean },
			{ waitFor },
		) =>
			Effect.gen(function* () {
				if (!asks) {
					for (;;) yield* waitFor("said");
				}
				yield* step(
					"access",
					openRequest({
						call: { name: "amend", input: says ? { text: "ADA-INPUT" } : null },
						for: "user:ada",
						may: ["user:bob"],
						why: says ? "ADA-WHY" : "",
					}),
				);
				const { request, granted } = yield* waitFor(REQUEST_WAIT);
				if (!granted) return "not granted";
				yield* runGranted("run", request, { tools: TOOLS });
				return "ran";
			}),
		{
			version: "1",
			input: Schema.Struct({ asks: Schema.Boolean, says: Schema.Boolean }),
			waits: {
				said: { answer: "anyone", payload: said },
				[REQUEST_WAIT]: {
					answer: "flow",
					payload: Schema.Struct({
						request: Schema.String,
						granted: Schema.Boolean,
					}),
				},
			},
		},
	),
	TOOLS,
);

const talking = flow(
	"Note.talk",
	({ more }: { readonly more: boolean }, { waitFor }) =>
		Effect.gen(function* () {
			if (more) return yield* step("close", continueAs({ more: false }));
			yield* waitFor("said");
			return null;
		}),
	{
		version: "1",
		input: Schema.Struct({ more: Schema.Boolean }),
		waits: { said: { answer: "anyone", payload: said } },
	},
);

const FLOWS = [asking, talking];

const using = (use: (store: PostgresStore) => Effect.Effect<void, unknown>) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, {
						facts: FACTS,
						flows: FLOWS,
					});
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const ask = (
	store: PostgresStore,
	id: string,
	by: string,
	{ asks = true, says = true } = {},
) =>
	Effect.exit(
		runFlow(asking, {
			store,
			id,
			input: { asks, says },
			worker: "w",
			by: `user:${by}`,
		}),
	);

const talk = (store: PostgresStore, id: string) =>
	Effect.exit(
		runFlow(talking, {
			store,
			id,
			input: { more: true },
			worker: "w",
			by: "user:ada",
		}),
	);

const adaSays = (store: PostgresStore, id: string) =>
	signal(store, asking, id, "said", { text: "ADA-SAID" }).pipe(
		Effect.provideService(
			CallerRead,
			Effect.succeed({ source: "command", user: { id: "ada" } } as const),
		),
	);

const opened = (id: string, by: string) => ({
	entityId: id,
	facts: [{ type: "Opened", by, text: "hi" }],
});

const ACT = { person: "ada", by: "user:admin", reason: "gone" } as const;

const endAll = (store: PostgresStore) =>
	Effect.gen(function* () {
		const all = {
			ended: [] as string[],
			withdrawn: [] as string[],
			left: [] as string[],
		};
		for (let after: string | undefined; ; ) {
			const page = yield* endPersonStreams(store, { ...ACT, after });
			all.ended.push(...page.ended);
			all.withdrawn.push(...page.withdrawn);
			all.left.push(...page.left.map(({ id }) => id));
			if (page.next === undefined) return all;
			after = page.next;
		}
	});

const stateOf = (store: PostgresStore, id: string) =>
	Effect.map(store.instance(id), (row) => row?.state);

const requestState = (store: PostgresStore, id: string) =>
	Effect.map(
		store.load(requestAt(id, "access")),
		(facts) => requestOf(facts)?.state,
	);

const factCount = (store: PostgresStore) =>
	Effect.map(
		store.sql<{
			readonly n: number;
		}>`SELECT count(*)::int4 AS n FROM facts`,
		([row]) => row?.n,
	);

test("a person's streams are walked a page at a time by cursor, each once, and never while a backfill is due", () =>
	using((store) =>
		Effect.gen(function* () {
			const many = 2 * PERSON_PAGE + 5;
			const ids = Array.from(
				{ length: many },
				(_, n) => `Talk:${String(n).padStart(4, "0")}`,
			);
			yield* store.append(
				ids.map((id, n) => opened(id, n % 2 === 0 ? "ada" : "user:ada")),
			);
			yield* store.append([opened("Talk:0001x", "eva")]);
			const first = yield* personStreams(store, { person: "user:ada" });
			expect(first.streams).toHaveLength(PERSON_PAGE);
			yield* eraseStream(store, "Talk:0150", {
				person: "ada",
				by: "user:admin",
			});
			yield* store.append([
				opened("Talk:0000behind", "ada"),
				opened("Talk:9998", "ada"),
				{
					entityId: "Talk:9999",
					facts: [
						{ type: "Opened", by: "ada", text: "" },
						{ type: "Said", text: "of nobody named" },
					],
				},
			]);
			const seen = [...first.streams];
			for (let after = first.next; after !== undefined; ) {
				const page = yield* personStreams(store, { person: "ada", after });
				seen.push(...page.streams);
				after = page.next;
			}
			expect(seen.map(({ id }) => id)).toEqual([
				...ids,
				"Talk:9998",
				"Talk:9999",
			]);
			expect(seen.flatMap(({ id, holds }) => (holds ? [] : [id]))).toEqual([
				"Talk:0150",
			]);

			yield* store.sql`DELETE FROM person_marks`;
			for (const read of [
				personStreams(store, ACT),
				endPersonStreams(store, ACT),
			]) {
				expect((yield* Effect.flip(read)).message).toContain(
					"psytogen backfill",
				);
			}
		}),
	));

test("a person's own flows are ended and nobody else's, an always-on agent that takes no message to go on without them and one a worker runs left with why", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* ask(store, "zed:hers", "ada");
			yield* talk(store, "Note.talk:long");
			yield* ask(store, "agent:shared", "ada", { asks: false });
			yield* adaSays(store, "agent:shared");
			yield* ask(store, "agent:shared", "ada", { asks: false });
			yield* ask(store, "Note.ask:busy", "ada", { asks: false });
			yield* ask(store, "Note.ask:evas", "eva", { asks: false });
			yield* adaSays(store, "Note.ask:evas");
			yield* ask(store, "Note.ask:evas", "eva", { asks: false });
			const evas = yield* store.load("Note.ask:evas");

			const held = yield* exclusive(
				store.sql,
				"Note.ask:busy",
				endPersonStreams(store, ACT),
			);
			const page = held._tag === "Some" ? held.value : undefined;
			expect(page?.streams.map(({ id }) => id)).toContain("Note.ask:evas");
			expect(page).toMatchObject({
				ended: ["Note.talk:long#2", "zed:hers"],
				withdrawn: [],
			});
			expect(
				new Map(page?.left.map(({ id, why }) => [id, why] as const)),
			).toEqual(
				new Map([
					["agent:shared", expect.stringContaining("always on")],
					["Note.ask:busy", expect.stringContaining("running now")],
				]),
			);
			expect(yield* stateOf(store, "zed:hers")).toBe("ended");
			expect(yield* requestState(store, "zed:hers")).toBe("withdrawn");
			expect(yield* stateOf(store, "Note.talk:long")).toBe("closed");
			expect(yield* stateOf(store, "Note.talk:long#2")).toBe("ended");
			expect(yield* store.load("Note.ask:evas")).toEqual(evas);
			expect((yield* store.load("zed:hers")).at(-1)?.payload).toEqual(
				expect.objectContaining({ by: "user:admin", reason: "gone" }),
			);

			expect(yield* endAll(store)).toEqual({
				ended: ["Note.ask:busy"],
				withdrawn: [],
				left: ["agent:shared"],
			});
		}),
	));

test("a request for them in another's flow, one with no text too, is withdrawn and that flow goes on, and one granted is left until its call has run", () =>
	using((store) =>
		Effect.gen(function* () {
			for (const id of ["Note.ask:open", "Note.ask:granted"]) {
				yield* ask(store, id, "eva");
			}
			yield* ask(store, "Note.ask:bare", "eva", { says: false });
			const granted = requestAt("Note.ask:granted", "access");
			yield* runService(
				answer,
				{ request: granted },
				{ source: "command", user: { id: "bob" } },
				store,
			);
			const open = requestAt("Note.ask:open", "access");
			expect(yield* endPersonStreams(store, ACT)).toMatchObject({
				ended: [],
				withdrawn: [requestAt("Note.ask:bare", "access"), open],
				left: [{ id: granted, why: expect.stringContaining("granted") }],
			});
			expect(yield* store.load(inboxOf("Note.ask:open"))).toMatchObject([
				{ payload: { payload: { request: open, granted: false } } },
			]);
			ran.length = 0;
			for (const id of ["Note.ask:open", "Note.ask:granted"]) {
				yield* ask(store, id, "eva");
			}
			const result = (id: string) =>
				Effect.map(store.load(id), (facts) => facts.at(-1)?.payload.result);
			expect(yield* result("Note.ask:open")).toBe("not granted");
			expect(yield* result("Note.ask:granted")).toBe("ran");
			expect(ran).toEqual(["ADA-INPUT"]);
			for (const request of [open, granted]) {
				expect(
					yield* eraseStream(store, request, {
						person: "ada",
						by: "user:admin",
					}),
				).not.toHaveProperty("left");
			}
		}),
	));

test("a walk stopped part way is finished by the next, and one more writes nothing", () =>
	using((store) =>
		Effect.gen(function* () {
			const ids = ["a", "b", "c", "d"].map((each) => `Note.ask:${each}`);
			for (const id of ids) yield* ask(store, id, "ada");
			let ends = 0;
			const stopping: PostgresStore = {
				...store,
				append: (writes, options) =>
					ends++ < 2 ? store.append(writes, options) : Effect.interrupt,
			};
			yield* Effect.exit(endPersonStreams(stopping, ACT));
			expect(yield* Effect.forEach(ids, (id) => stateOf(store, id))).toEqual([
				"ended",
				"ended",
				"waiting",
				"waiting",
			]);
			expect((yield* endAll(store)).ended).toEqual(ids.slice(2));
			const facts = yield* factCount(store);
			expect(yield* endAll(store)).toEqual({
				ended: [],
				withdrawn: [],
				left: [],
			});
			expect(yield* factCount(store)).toBe(facts);
		}),
	));

test("an answer not yet committed is waited for and never deadlocks with the walk, which then meets what it left", () =>
	using((store) =>
		Effect.gen(function* () {
			const evas = requestAt("Note.ask:evas", "access");
			for (const [id, by, after, did] of [
				["Note.ask:evas", "eva", "granted", { left: [{ id: evas }] }],
				["Note.ask:hers", "ada", "withdrawn", { ended: ["Note.ask:hers"] }],
			] as const) {
				yield* ask(store, id, by);
				const request = requestAt(id, "access");
				const half = yield* Deferred.make<void>();
				const walk = yield* Effect.forkChild(
					Effect.andThen(Deferred.await(half), endPersonStreams(store, ACT)),
				);
				const waitedFor = Effect.gen(function* () {
					yield* Deferred.succeed(half, undefined);
					for (let waits = 0; waits === 0; ) {
						const [row] = yield* store.sql<{
							readonly n: number;
						}>`SELECT count(*)::int4 AS n FROM pg_locks
							WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
						waits = row?.n ?? 0;
					}
				});
				yield* store.append(
					[
						{
							entityId: request,
							facts: [{ type: "request_granted", by: "user:bob" }],
						},
						{
							entityId: inboxOf(id),
							facts: [
								{
									type: "message_received",
									name: REQUEST_WAIT,
									payload: { request, granted: true },
									from: "user:bob",
								},
							],
						},
					],
					{ inline: [() => waitedFor] },
				);
				expect(yield* Fiber.join(walk)).toMatchObject(did);
				expect(yield* requestState(store, id)).toBe(after);
			}
			expect(yield* stateOf(store, "Note.ask:hers")).toBe("ended");
		}),
	));

test("walks, answers, messages and erasures at once meet no deadlock, and the last walk leaves nothing of theirs running", () =>
	using((store) =>
		Effect.gen(function* () {
			const each = Array.from({ length: 12 }, (_, n) => n);
			yield* Effect.forEach(
				each.flatMap((n) => [
					ask(store, `Note.ask:hers${n}`, "ada"),
					ask(store, `Note.ask:evas${n}`, "eva"),
				]),
				(run) => run,
				{ concurrency: 4 },
			);
			const person = { person: "ada", by: "user:admin" } as const;
			const flows = each.flatMap((n) => [
				`Note.ask:evas${n}`,
				`Note.ask:hers${n}`,
			]);
			const others = flows.flatMap((id) => [
				runService(
					answer,
					{ request: requestAt(id, "access") },
					{ source: "command", user: { id: "bob" } },
					store,
				),
				adaSays(store, id),
				eraseStream(store, requestAt(id, "access"), person),
				eraseStream(store, `${id}/inbox`, person),
			]);
			const walks = [endAll(store), endAll(store), endAll(store)];
			const done = yield* Effect.all(
				[...walks, ...others].map((act) =>
					Effect.result(act as Effect.Effect<unknown, { _tag: string }>),
				),
				{ concurrency: 8 },
			);
			expect(
				done.filter(
					(result) =>
						result._tag === "Failure" && result.failure._tag === "StoreError",
				),
			).toEqual([]);
			const last = yield* endAll(store);
			expect(last.left.every((id) => id.startsWith("request:"))).toBe(true);
			for (const n of each) {
				expect(yield* stateOf(store, `Note.ask:hers${n}`)).toBe("ended");
				expect(yield* requestState(store, `Note.ask:hers${n}`)).toBe(
					"withdrawn",
				);
				expect(yield* requestState(store, `Note.ask:evas${n}`)).not.toBe(
					"open",
				);
			}
		}),
	));
