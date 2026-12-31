import { randomUUID } from "node:crypto";
import {
	type Calling,
	endFlow,
	type Flow,
	flowOn,
	postgresStore,
	replaceGateway,
	requestAt,
	runFlow,
	runService,
	scriptedModel,
	userParty,
	type Waits,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { expect, test } from "vitest";
import { POLICIES_OWED } from "../../src/modules/Acceptance/gate.ts";
import { accept } from "../../src/modules/Acceptance/services/accept.ts";
import { owed } from "../../src/modules/Acceptance/services/owed.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../src/modules/Agent/facts.ts";
import { baseUrl, createAuth } from "../../src/modules/Auth/auth.ts";
import { hashOf } from "../../src/modules/Auth/keys.ts";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { answer as answerRequest } from "../../src/modules/Auth/services/answer.ts";
import { testDeps as documentDeps } from "../../src/modules/Document/deps.ts";
import * as answer from "../../src/modules/Document/flows/answer.ts";
import * as bench from "../../src/modules/Document/flows/bench.ts";
import * as ingest from "../../src/modules/Document/flows/ingest.ts";
import { ALL } from "../../src/modules/Document/scope.ts";
import { add } from "../../src/modules/Document/services/add.ts";
import { ask } from "../../src/modules/Erasure/services/ask.ts";
import { erasePerson } from "../../src/modules/Erasure/services/erasePerson.ts";
import { exported } from "../../src/modules/Erasure/services/exported.ts";
import { exportPerson } from "../../src/modules/Erasure/services/exportPerson.ts";
import { erase } from "../../src/modules/Files/gateways/erase.ts";
import { eraseFiles } from "../../src/modules/Files/gateways/eraseFiles.ts";
import { exportFiles } from "../../src/modules/Files/gateways/exportFiles.ts";
import { put } from "../../src/modules/Files/gateways/put.ts";
import { testDeps as orderDeps } from "../../src/modules/Order/deps.ts";
import * as triage from "../../src/modules/Order/flows/triage.ts";
import { addNote } from "../../src/modules/Order/services/addNote.ts";
import { make } from "../../src/modules/Order/services/make.ts";
import { smsSend } from "../../src/modules/Order/services/smsSend.ts";
import { triageSend } from "../../src/modules/Order/services/triageSend.ts";
import { testDeps as toolDeps } from "../../src/modules/Tool/deps.ts";
import * as helper from "../../src/modules/Tool/flows/helper.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import {
	TEST_MODEL,
	withTestModel,
} from "../../src/providers/models/models.ts";
import {
	mountStore,
	openStore,
	projected,
	useFlows,
} from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { scriptedCorpus } from "../Document.scripted.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

const PNG = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x42,
]);

const ada = `ada-${randomUUID()}`;
const bob = `bob-${randomUUID()}`;

const callerFor = (
	id: string,
	role: string | null = null,
	source: "trpc" | "agent" | "mcp" = "trpc",
): Calling => ({ source, address: TEST_ADDRESS, user: { id, role } });

const root = callerFor("root", ADMIN);

test(
	"a person is handed all the project holds of them and nothing of another: as themself, over MCP and through an agent alike, a page of one as one of fifty; a shared agent's memory and an ask's prompt are not handed over; an export read across an erasure ends, and one of a person erased holds what they accepted alone; every text of theirs in any table is handed over, and none is left once they are erased",
	() =>
		withTestDatabase((url) => {
			useFlows(registrations.flatMap(({ flows }) => flows));
			const chat = (name: string) =>
				triage.definition(
					orderDeps({
						models: withTestModel(
							scriptedModel([
								{
									tool: {
										name: "access",
										input: {
											name: "refund",
											input: { id: `${name}-REFUNDED` },
											why: `${name}-WHY`,
										},
									},
								},
								{ text: `${name}-TOLD` },
							]),
						),
					}),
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
						yield* store.append([
							{
								entityId: agentId("support"),
								facts: [
									{
										type: "AgentConfigured",
										id: "support",
										persona: "PROMPT-PERSONA",
										model: TEST_MODEL,
										tools: ["refund"],
										callers: ["signed-in"],
										by: "admin",
									},
								],
								versions: agentVersions,
							},
						]);
						yield* store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES ('root', 'root', 'root@example.com', ${ADMIN}, now())`;
						const terms = (yield* runService(owed, {}, root, store)).owed
							.filter(({ asks }) => asks === "acceptance")
							.map(({ policy, version }) => ({ policy, version }));
						for (const [name, id] of [
							["ADA", ada],
							["BOB", bob],
						] as const) {
							const as = callerFor(id);
							yield* store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES (${id}, ${`${name}-NAMED`}, ${`${id}@example.com`}, ${ADMIN}, now())`;
							yield* store.sql`INSERT INTO "session" (id, token, "userId", "userAgent", "expiresAt", "updatedAt") VALUES (${`s-${name}`}, ${`SECRET-${name}`}, ${id}, ${`${name}-BROWSER`}, now(), now())`;
							yield* store.sql`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES (${`k-${name}`}, ${id}, ${`${name}-KEYED`}, ${`SECRET-HASH-${name}`})`;
							yield* runService(make, { id: `o-${name}` }, as, store);
							for (const n of [1, 2, 3]) {
								yield* runService(
									addNote,
									{ id: `n-${name}-${n}`, text: `${name}-NOTED-${n}` },
									callerFor(id, ADMIN),
									store,
								);
							}
							yield* runService(accept, { policies: terms }, as, store);
							yield* put(id, PNG);
							const document = `d-${name}`;
							yield* runService(
								add,
								{
									id: document,
									title: `${name}-TITLE`,
									text: `${name}-WROTE a refund`,
								},
								callerFor(id, ADMIN),
								store,
							);
							const ran = <I, O, E, W extends Waits>(
								flow: Flow<I, O, E, W>,
								at: string,
								input: I,
							) =>
								runFlow(flow, {
									store,
									id: flowOn(flow.name, at),
									input,
									worker: "test",
									by: userParty(id),
								}).pipe(scriptedCorpus([document]));
							yield* ran(ingest.definition(documentDeps()), document, {
								id: document,
							});
							yield* ran(
								answer.definition(
									documentDeps({
										models: withTestModel(
											scriptedModel([{ text: `${name}-ANSWERED` }]),
										),
									}),
								),
								`a-${name}`,
								{
									id: `a-${name}`,
									question: `${name}-ASKED refund`,
									scope: ALL,
								},
							);
							yield* ran(bench.definition(documentDeps()), `b-${name}`, {
								id: `b-${name}`,
								documents: [document],
								queries: [{ id: "q-1", text: `${name}-QUERIED refund` }],
								scope: ALL,
							});
							yield* runService(
								smsSend,
								{ destination: name.toLowerCase(), text: `${name}-SENT` },
								callerFor(id, ADMIN),
								store,
							);
							const at = flowOn(triage.NAME, `c-${name}`);
							const run = Effect.exit(
								runFlow(chat(name), {
									store,
									id: at,
									input: { id: `c-${name}`, agent: "support" },
									worker: "test",
									by: userParty(id),
								}),
							);
							yield* run;
							yield* runService(
								triageSend,
								{ id: `c-${name}`, payload: { text: `${name}-TYPED` } },
								as,
								store,
							);
							yield* run;
							yield* runService(
								answerRequest,
								{
									request: requestAt(at, "turn-1-1/access"),
									granted: false,
									reason: `${name}-DECLINED`,
								},
								as,
								store,
							);
							yield* run;
						}
						yield* store.append([
							{
								entityId: `${flowOn(triage.NAME, "c-BOB")}/inbox`,
								facts: [
									{
										type: "message_received",
										name: "message",
										payload: { text: "ADA-GUEST" },
										from: userParty(ada),
									},
								],
							},
							{
								entityId: "agent:shared",
								facts: [
									{
										type: "flow_started",
										flow: helper.NAME,
										version: helper.definition(toolDeps()).version,
										input: {
											id: "shared",
											agent: "shared",
											summary: "MEMORY of everybody",
										},
										by: userParty(ada),
										whose: [],
									},
								],
							},
							{
								entityId: "agent:shared/inbox",
								facts: [
									[ada, "ADA"],
									[bob, "BOB"],
								].map(([id, name]) => ({
									type: "message_received",
									name: "message",
									payload: { text: `${name}-SHARED` },
									from: userParty(id as string),
								})),
							},
						]);
						yield* runService(ask, {}, callerFor(ada), store);

						const all = <E, R>(
							read: (
								before?: string,
							) => Effect.Effect<
								{ readonly items: readonly unknown[]; readonly next?: string },
								E,
								R
							>,
						) =>
							Effect.gen(function* () {
								const items: unknown[] = [];
								let next: string | undefined;
								do {
									const page = yield* read(next);
									items.push(...page.items);
									next = page.next;
								} while (next !== undefined);
								return items;
							});
						const own = (caller: Calling, limit: number) =>
							all((before) =>
								runService(exported, { before, limit }, caller, store),
							);
						const ofPerson = (person: string, limit = 50) =>
							all((before) =>
								runService(
									exportPerson,
									{ person, before, limit },
									root,
									store,
								),
							);
						const words = (of: unknown) =>
							new Set(JSON.stringify(of).match(/\b(?:ADA|BOB)-[A-Z]+/g));

						const standing = Effect.gen(function* () {
							const tables = yield* store.sql<{ readonly name: string }>`
								SELECT table_name AS name FROM information_schema.tables
								WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'`;
							const rows = yield* Effect.forEach(
								tables,
								({ name }) =>
									store.sql`SELECT to_jsonb(held) AS row FROM ${store.sql(name)} AS held`,
							);
							return words(rows);
						});

						const adas = yield* own(callerFor(ada), 50);
						const bobs = yield* own(callerFor(bob), 50);
						expect(yield* standing).toEqual(words([adas, bobs]));
						for (const [name, items] of [
							["ADA", adas],
							["BOB", bobs],
						] as const) {
							expect(words(items), name).toEqual(
								new Set(
									[
										...["BROWSER", "DECLINED", "KEYED", "NAMED", "NOTED"],
										...["REFUNDED", "SHARED", "TOLD", "TYPED", "WHY"],
										...["ANSWERED", "ASKED", "QUERIED", "SENT"],
										...["TITLE", "WROTE"],
										...(name === "ADA" ? ["GUEST"] : []),
									].map((word) => `${name}-${word}`),
								),
							);
							expect(JSON.stringify(items)).not.toMatch(/SECRET|MEMORY|PROMPT/);
						}
						const from = (items: unknown) =>
							new Set((items as { from: string }[]).map((each) => each.from));
						expect(from(adas)).toEqual(
							new Set([
								...["streams", "acceptances", "note", "files"],
								...["request", "accounts"],
							]),
						);
						expect(yield* own(callerFor(ada), 1)).toEqual(adas);
						expect(yield* own(callerFor(ada, null, "agent"), 7)).toEqual(adas);
						expect(yield* own(callerFor(ada, null, "mcp"), 7)).toEqual(adas);
						expect(yield* ofPerson(ada)).toEqual(
							(adas as { from: string; data: object }[]).map((each) =>
								each.from === "files"
									? { ...each, data: { size: PNG.length } }
									: each,
							),
						);
						expect(yield* ofPerson("nobody")).toEqual([]);

						const down = yield* Effect.result(
							ofPerson(ada).pipe(
								replaceGateway(exportFiles, () =>
									Effect.fail({
										reason: "the store is down",
										next: "try again later",
										kind: "unavailable" as const,
									}),
								),
							),
						);
						expect(down).toMatchObject({
							_tag: "Failure",
							failure: { kind: "unavailable" },
						});

						yield* endFlow(store, "agent:shared", { reason: "it is over" });
						let erased = false;
						const across = yield* all((before) =>
							Effect.gen(function* () {
								if (before !== undefined && !erased) {
									erased = true;
									expect(
										yield* runService(
											erasePerson,
											{ person: ada },
											root,
											store,
										),
									).toMatchObject({ state: "erased" });
								}
								return yield* runService(
									exportPerson,
									{ person: ada, before, limit: 2 },
									root,
									store,
								);
							}),
						);
						expect(erased).toBe(true);
						expect([...words(across)].filter((w) => /BOB/.test(w))).toEqual([]);

						const [both, beside] = yield* Effect.all(
							[
								ofPerson(bob, 3),
								runService(erasePerson, { person: bob }, root, store),
							],
							{ concurrency: 2 },
						);
						expect(beside).toMatchObject({ state: "erased" });
						expect([...words(both)].filter((w) => /ADA/.test(w))).toEqual([]);

						expect(words(yield* ofPerson(ada))).toEqual(new Set(["ADA-GUEST"]));
						yield* runService(erasePerson, { person: ada }, root, store);
						for (const id of [ada, bob]) {
							const kept = yield* ofPerson(id);
							expect(kept).toHaveLength(terms.length);
							expect(from(kept)).toEqual(new Set(["acceptances"]));
							yield* erase(id);
						}
						expect(yield* standing).toEqual(new Set());
					}),
				),
			);
		}),
	60_000,
);

test("over HTTP a person who owes terms is handed their own data, by session and by key, the files it links to among it, and nothing else they must sign in for, an admin's export of them linking to none, and the page after the one they hold is refused once an erasure of them has signed them out, while it still runs", () =>
	withTestDatabase(async (url) => {
		const pool = new pg.Pool({ connectionString: url });
		const app = buildApp(createAuth(prismaClient(pool)));
		await mountStore(registrations, {
			url,
			sessions: true,
			callerStatement,
			closing: (stop) => app.addHook("onClose", stop),
			close: () => app.close(),
		});
		const kept: string[] = [];
		try {
			const base = await app.listen({ port: 0, host: "127.0.0.1" });
			const signUp = await signedUp(app, pool, {
				email: "ada@example.com",
				password: "a-long-enough-password",
				name: "ADA-NAMED",
			});
			const person: string = signUp.json().user.id;
			kept.push(person);
			const cookie = signUp.cookies
				.map((each) => `${each.name}=${each.value}`)
				.join("; ");
			const key = `an-obviously-fake-key-${randomUUID()}`;
			await pool.query(
				`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k', $1, 'k', $2)`,
				[person, hashOf(key)],
			);
			const asked = async (
				procedure: string,
				input: object,
				headers: Record<string, string> = { cookie },
			) => {
				const answered = await fetch(
					new URL(
						`/trpc/${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`,
						base,
					),
					{ headers },
				);
				return {
					status: answered.status,
					body: (await answered.json()) as {
						result?: {
							data: {
								items: { from: string; data: unknown }[];
								next?: string;
							};
						};
						error?: { data: { refused?: string } };
					},
				};
			};
			const refused = await asked("auth.waiting", {});
			expect([refused.status, refused.body.error?.data.refused]).toEqual([
				403,
				POLICIES_OWED,
			]);
			const { sha256 } = await Effect.runPromise(put(person, PNG));
			const whole = await asked("erasure.exported", { limit: 50 });
			const links = (whole.body.result?.data.items ?? []).flatMap((each) =>
				each.from === "files" ? [each.data] : [],
			);
			const path = `/api/files/${sha256}`;
			const link = new URL(path, baseUrl()).href;
			expect(links).toEqual([{ size: PNG.length, link }]);
			const opened = (headers: Record<string, string> = { cookie }) =>
				fetch(new URL(path, base), { headers });
			const file = await opened();
			expect(file.status).toBe(200);
			expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);
			const absent = await opened({});
			const missing = [absent.status, await absent.text()];
			expect(missing[0]).toBe(404);
			await Effect.runPromise(erase(person));
			const first = await asked("erasure.exported", { limit: 1 });
			expect(first.status).toBe(200);
			const page = first.body.result?.data;
			expect(page?.items.map(({ from }) => from)).toEqual(["accounts"]);
			expect(JSON.stringify(page)).toContain("ADA-NAMED");
			const byKey = { authorization: `Bearer ${key}` };
			const keyed = await asked("erasure.exported", { limit: 1 }, byKey);
			expect(keyed.body.result?.data).toEqual(page);
			const before = page?.next;
			expect(before).toBeDefined();

			await pool.query(
				`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES ('root', 'root', 'root@example.com', $1, now())`,
				[ADMIN],
			);
			await Effect.runPromise(put(person, PNG));
			const theirs = await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const { store } = yield* openStore(url, registrations, {
							callerStatement,
						});
						return yield* runService(
							exportPerson,
							{ person, limit: 50 },
							root,
							store,
						);
					}),
				),
			);
			expect(
				theirs.items.flatMap((each) =>
					each.from === "files" ? [[each.id, each.data]] : [],
				),
			).toEqual([[sha256, { size: PNG.length }]]);
			let during: number | undefined;
			const erased = await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const { store } = yield* openStore(url, registrations, {
							callerStatement,
						});
						return yield* runService(erasePerson, { person }, root, store);
					}),
				).pipe(
					replaceGateway(eraseFiles, () =>
						Effect.promise(async () => {
							during = (await asked("erasure.exported", { limit: 1, before }))
								.status;
							return 0;
						}),
					),
				),
			);
			expect(erased).toMatchObject({ state: "erased" });
			expect(during).toBe(401);
			for (const headers of [{ cookie }, byKey, {}]) {
				const gone = await opened(headers);
				expect([gone.status, await gone.text()]).toEqual(missing);
			}
		} finally {
			for (const id of kept) await Effect.runPromise(erase(id));
			await app.close();
			await endPool(pool);
		}
	}));
