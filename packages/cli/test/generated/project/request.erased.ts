import { randomUUID } from "node:crypto";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import {
	type Calling,
	flowOn,
	type PostgresStore,
	postgresStore,
	replaceGateway,
	runFlow,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { expect, test } from "vitest";
import { createAuth } from "../../src/modules/Auth/auth.ts";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { issueKey } from "../../src/modules/Auth/services/issueKey.ts";
import { add } from "../../src/modules/Document/services/add.ts";
import { testDeps } from "../../src/modules/Erasure/deps.ts";
import { definition, NAME } from "../../src/modules/Erasure/flows/walk.ts";
import { ask } from "../../src/modules/Erasure/services/ask.ts";
import { erasePerson } from "../../src/modules/Erasure/services/erasePerson.ts";
import { requestsList } from "../../src/modules/Erasure/services/requestsList.ts";
import { erase } from "../../src/modules/Files/gateways/erase.ts";
import { put } from "../../src/modules/Files/gateways/put.ts";
import { filesOf, withStore } from "../../src/modules/Files/objects.ts";
import { addNote } from "../../src/modules/Order/services/addNote.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import {
	flowStore,
	openStore,
	projected,
	useFlows,
} from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

const callerOf = (id: string, role: string | null): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id, role },
});

const PNG = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x41,
]);

const root = callerOf(`root-${randomUUID()}`, ADMIN);

const walked = (
	store: PostgresStore,
	takes: () => Effect.Effect<number, string>,
) =>
	Effect.result(
		runFlow(definition(testDeps({ every: "100 millis" })), {
			store,
			id: flowOn(NAME, "one"),
			input: {},
			worker: "test",
			interval: "1 millis",
		}).pipe(replaceGateway(erase, takes)),
	);

test("an erasure the file store stops is listed unfinished with why, and tried again at each wake until it is done, an admin's own call among them, leaving nobody named", () =>
	withTestDatabase((url) => {
		useFlows(registrations.flatMap(({ flows }) => flows));
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = projected(
						yield* postgresStore(url, {
							callerStatement,
							facts: registrations.flatMap(({ facts }) => facts ?? []),
							rebuilds: registrations.flatMap((each) =>
								Object.values(each.rebuilds),
							),
							flows: registrations.flatMap(({ flows }) => flows),
						}),
						registrations,
					);
					yield* store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES (${root.user?.id ?? ""}, 'root', 'root@example.com', ${ADMIN}, now())`;
					const asks = (person: string) =>
						Effect.gen(function* () {
							yield* store.sql`INSERT INTO "user" (id, name, email, "updatedAt") VALUES (${person}, 'NAMED', ${`${person}@example.com`}, now())`;
							yield* runService(ask, {}, callerOf(person, null), store);
						});
					const listed = runService(requestsList, {}, root, store);
					const down = () => Effect.fail("the store is down");
					const up = () => Effect.succeed(0);
					const unfinished = (person: string) => ({
						person,
						state: "unfinished",
						still_left: [{ id: "files", why: "the store is down" }],
					});

					const ada = `ada-${randomUUID()}`;
					yield* asks(ada);
					expect(
						yield* runService(erasePerson, { person: ada }, root, store).pipe(
							replaceGateway(erase, down),
						),
					).toMatchObject({ state: "unfinished" });
					expect((yield* listed).items).toMatchObject([unfinished(ada)]);

					const bob = `bob-${randomUUID()}`;
					yield* asks(bob);
					yield* store.sql`UPDATE erasure_request SET runs_at = asked_at WHERE person = ${bob}`;
					for (const _ of [1, 2]) {
						expect(yield* walked(store, down)).toMatchObject({
							failure: { _tag: "Waiting" },
						});
						expect((yield* listed).items).toHaveLength(2);
						expect((yield* listed).items).toEqual(
							expect.arrayContaining(
								[ada, bob].map((each) =>
									expect.objectContaining(unfinished(each)),
								),
							),
						);
						yield* Effect.sleep("200 millis");
					}
					expect(yield* walked(store, up)).toMatchObject({
						failure: { _tag: "Waiting" },
					});

					expect((yield* listed).items).toEqual([]);
					for (const table of ["facts", "erasure_request", "user"]) {
						const naming =
							yield* store.sql`SELECT 1 FROM ${store.sql(table)} t WHERE position(${ada} in t::text) > 0 OR position(${bob} in t::text) > 0`;
						expect(naming, table).toHaveLength(0);
					}
				}),
			),
		);
	}));

test("a key of a person's asks, reads and cancels as they do, and is refused what they are; one that is nobody's asks nothing", () =>
	withTestDatabase(async (url) => {
		const pool = new pg.Pool({ connectionString: url });
		const app = buildApp(createAuth(prismaClient(pool)));
		try {
			const made = await signedUp(app, pool, {
				email: "ada@example.com",
				password: "a-long-enough-password",
				name: "ada",
			});
			const { id } = (made.json() as { user: { id: string } }).user;
			await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						yield* openStore(url, registrations, { callerStatement });
						const { key } = yield* runService(
							issueKey,
							{ user: id, name: "erasure" },
							callerOf(id, null),
							flowStore(),
						);
						const called = (
							method: "GET" | "POST",
							name: string,
							bearer = key,
						) =>
							Effect.promise(async () => {
								const answer = await app.inject({
									method,
									url: `/trpc/erasure.${name}`,
									headers: {
										authorization: `Bearer ${bearer}`,
										"content-type": "application/json",
									},
									...(method === "POST" ? { payload: "{}" } : {}),
								});
								return [answer.statusCode, answer.json().result?.data?.state];
							});
						expect(yield* called("POST", "ask", "nobody")).toEqual([
							401,
							undefined,
						]);
						expect(yield* called("POST", "ask")).toEqual([200, "asked"]);
						expect(yield* called("GET", "asked?input=%7B%7D")).toEqual([
							200,
							"asked",
						]);
						expect(yield* called("GET", "requestsList?input=%7B%7D")).toEqual([
							403,
							undefined,
						]);
						expect(yield* called("POST", "cancel")).toEqual([200, "cancelled"]);
					}),
				),
			);
		} finally {
			await app.close();
			await endPool(pool);
		}
	}));

test("once the walk has erased a person, no table and no stored object holds their text or file, their id stands only where the list says, never in the walk's journal or their request, and another's request, rows, streams and file are unmoved", () =>
	withTestDatabase((url) => {
		useFlows(registrations.flatMap(({ flows }) => flows));
		const [ada, bob] = [`ada-${randomUUID()}`, `bob-${randomUUID()}`];
		const objectsOf = (person: string) =>
			withStore(
				async (s3, bucket) =>
					(
						await s3.send(
							new ListObjectsV2Command({
								Bucket: bucket,
								Prefix: filesOf(person),
							}),
						)
					).KeyCount ?? 0,
			);
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = projected(
						yield* postgresStore(url, {
							callerStatement,
							facts: registrations.flatMap(({ facts }) => facts ?? []),
							rebuilds: registrations.flatMap((each) =>
								Object.values(each.rebuilds),
							),
							flows: registrations.flatMap(({ flows }) => flows),
						}),
						registrations,
					);
					const holding = Effect.fn(function* (...words: string[]) {
						const tables = yield* store.sql<{
							readonly name: string;
						}>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;
						const found: { table: string; row: string }[] = [];
						for (const { name } of tables) {
							const rows = yield* store.sql<{
								readonly row: string;
							}>`SELECT t::text AS row FROM ${store.sql(name)} AS t ORDER BY 1`;
							for (const { row } of rows)
								if (words.some((word) => row.includes(word)))
									found.push({ table: name, row });
						}
						return found;
					});
					for (const [at, person] of [ada, bob].entries()) {
						const word = `WROTE-${person}`;
						const by = callerOf(person, ADMIN);
						yield* store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES (${person}, ${word}, ${`${person}@example.com`}, ${ADMIN}, now())`;
						yield* runService(
							addNote,
							{ id: `n-${at}`, text: word },
							by,
							store,
						);
						yield* runService(
							add,
							{ id: `d-${at}`, title: word, text: word },
							by,
							store,
						);
						yield* put(person, PNG);
						yield* runService(ask, {}, by, store);
					}
					yield* store.sql`UPDATE erasure_request SET runs_at = asked_at WHERE person = ${ada}`;
					const bobs = yield* holding(bob);
					expect(yield* holding(`WROTE-${ada}`)).not.toEqual([]);

					expect(
						yield* Effect.result(
							runFlow(definition(testDeps({ every: "1 hour" })), {
								store,
								id: flowOn(NAME, "one"),
								input: {},
								worker: "test",
								interval: "1 millis",
							}),
						),
					).toMatchObject({ failure: { _tag: "Waiting" } });

					expect(yield* holding(`WROTE-${ada}`, `${ada}@`)).toEqual([]);
					expect(yield* objectsOf(ada)).toBe(0);
					const naming = yield* holding(ada);
					expect([...new Set(naming.map(({ table }) => table))]).toEqual([
						"document_index",
						"facts",
						"instances",
						"person_streams",
					]);
					expect(
						naming.filter(({ row }) => /^\((\d+,)?Erasure\.walk:/.test(row)),
					).toEqual([]);
					expect(
						yield* store.sql`SELECT person, state FROM erasure_request ORDER BY state`,
					).toEqual([
						{ person: bob, state: "asked" },
						{ person: null, state: "erased" },
					]);
					expect(yield* holding(bob)).toEqual(bobs);
					expect(yield* objectsOf(bob)).toBe(1);
					yield* erase(bob);
				}),
			),
		);
	}));
