import { randomUUID } from "node:crypto";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import {
	type Calling,
	endFlow,
	exclusive,
	type Flow,
	flowOn,
	type PostgresStore,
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
import { expect, test } from "vitest";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../src/modules/Agent/facts.ts";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { answer as answerRequest } from "../../src/modules/Auth/services/answer.ts";
import { testDeps as documentDeps } from "../../src/modules/Document/deps.ts";
import * as answer from "../../src/modules/Document/flows/answer.ts";
import * as bench from "../../src/modules/Document/flows/bench.ts";
import * as ingest from "../../src/modules/Document/flows/ingest.ts";
import { ALL } from "../../src/modules/Document/scope.ts";
import { add } from "../../src/modules/Document/services/add.ts";
import { erasePerson } from "../../src/modules/Erasure/services/erasePerson.ts";
import { erase } from "../../src/modules/Files/gateways/erase.ts";
import { put } from "../../src/modules/Files/gateways/put.ts";
import { filesOf, withStore } from "../../src/modules/Files/objects.ts";
import { testDeps as orderDeps } from "../../src/modules/Order/deps.ts";
import * as triage from "../../src/modules/Order/flows/triage.ts";
import { addNote } from "../../src/modules/Order/services/addNote.ts";
import { make } from "../../src/modules/Order/services/make.ts";
import { smsSend } from "../../src/modules/Order/services/smsSend.ts";
import { triageSend } from "../../src/modules/Order/services/triageSend.ts";
import { testDeps as toolDeps } from "../../src/modules/Tool/deps.ts";
import * as helper from "../../src/modules/Tool/flows/helper.ts";
import {
	TEST_MODEL,
	withTestModel,
} from "../../src/providers/models/models.ts";
import { projected, useFlows } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { scriptedCorpus } from "../Document.scripted.ts";
import { withTestDatabase } from "../database.ts";

const PNG = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x41,
]);

const objectsOf = (person: string) =>
	withStore(
		async (s3, bucket) =>
			(
				await s3.send(
					new ListObjectsV2Command({ Bucket: bucket, Prefix: filesOf(person) }),
				)
			).KeyCount ?? 0,
	);

const root: Calling = {
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id: "root", role: ADMIN },
};

const person = `ada-${randomUUID()}`;
const other = `bob-${randomUUID()}`;

const callerFor = (id: string): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id, role: ADMIN },
});

const caller = callerFor(person);

const asErased = (
	store: PostgresStore,
	then: () => Promise<void>,
): PostgresStore => {
	let begun = false;
	return {
		...store,
		append: (writes, options) =>
			Effect.gen(function* () {
				const erases = writes.some(({ facts }) =>
					facts.some(({ type }) => type === "person_erased"),
				);
				if (erases && !begun) {
					begun = true;
					yield* Effect.promise(then);
				}
				return yield* store.append(writes, options);
			}),
	};
};

test(
	"a person erased whole: signed out first, a call stopped by a worker and one by the file store leave their account and say why, what is written meanwhile is taken, the next takes the rest and the account though another's open flow holds text of theirs, until that is over, and a shared agent keeps its memory; then what they typed is in no table and no object, and nothing of another person has moved",
	() =>
		withTestDatabase((url) => {
			useFlows(registrations.flatMap(({ flows }) => flows));
			const says = (...texts: string[]) =>
				withTestModel(scriptedModel(texts.map((text) => ({ text }))));
			const chat = triage.definition(
				orderDeps({
					models: withTestModel(
						scriptedModel([
							{
								tool: {
									name: "access",
									input: {
										name: "refund",
										input: { id: "ADA-REFUNDED" },
										why: "ADA-WHY",
									},
								},
							},
							{ text: "ADA-TOLD" },
						]),
					),
				}),
			);
			const chatId = flowOn(triage.NAME, "c-1");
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
						yield* store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES (${person}, 'ADA-NAMED', ${`${person}@example.com`}, ${ADMIN}, now()), (${other}, 'bob', ${`${other}@example.com`}, ${ADMIN}, now()), ('root', 'root', 'root@example.com', ${ADMIN}, now())`;
						yield* store.append([
							{
								entityId: agentId("support"),
								facts: [
									{
										type: "AgentConfigured",
										id: "support",
										persona: "You answer questions about orders.",
										model: TEST_MODEL,
										tools: ["refund"],
										callers: ["signed-in"],
										by: "admin",
									},
								],
								versions: agentVersions,
							},
						]);

						yield* runService(make, { id: "o-1" }, caller, store);
						yield* runService(
							addNote,
							{ id: "n-1", text: "ADA-NOTED" },
							caller,
							store,
						);
						yield* runService(
							add,
							{ id: "d-1", title: "ADA-TITLE", text: "ADA-WROTE a refund" },
							caller,
							store,
						);
						const run = <I, O, E, W extends Waits>(
							flow: Flow<I, O, E, W>,
							id: string,
							input: I,
							by = person,
						) =>
							Effect.exit(
								runFlow(flow, {
									store,
									id,
									input,
									worker: "test",
									by: userParty(by),
								}).pipe(scriptedCorpus(["d-1"])),
							);
						const done = (exit: { readonly _tag: string }) =>
							expect(exit).toMatchObject({ _tag: "Success" });
						done(
							yield* run(
								ingest.definition(documentDeps()),
								flowOn(ingest.NAME, "d-1"),
								{ id: "d-1" },
							),
						);
						done(
							yield* run(
								answer.definition(
									documentDeps({ models: says("ADA-ANSWERED") }),
								),
								flowOn(answer.NAME, "a-1"),
								{ id: "a-1", question: "ADA-ASKED refund", scope: ALL },
							),
						);
						done(
							yield* run(
								bench.definition(documentDeps()),
								flowOn(bench.NAME, "b-1"),
								{
									id: "b-1",
									documents: ["d-1"],
									queries: [{ id: "q-1", text: "ADA-QUERIED refund" }],
									scope: ALL,
								},
							),
						);
						const input = { id: "c-1", agent: "support" };
						yield* run(chat, chatId, input);
						yield* runService(
							triageSend,
							{ id: "c-1", payload: { text: "ADA-TYPED" } },
							caller,
							store,
						);
						yield* run(chat, chatId, input);
						yield* runService(
							answerRequest,
							{
								request: requestAt(chatId, "turn-1-1/access"),
								granted: false,
								reason: "ADA-DECLINED",
							},
							caller,
							store,
						);
						yield* run(chat, chatId, input);
						yield* runService(
							smsSend,
							{ destination: "ada", text: "ADA-SENT" },
							caller,
							store,
						);

						const bob = callerFor(other);
						yield* runService(make, { id: "o-2" }, bob, store);
						yield* runService(
							addNote,
							{ id: "n-2", text: "BOB-NOTED" },
							bob,
							store,
						);
						yield* runService(
							add,
							{ id: "d-2", title: "BOB-TITLE", text: "BOB-WROTE a refund" },
							bob,
							store,
						);
						done(
							yield* run(
								ingest.definition(documentDeps()),
								flowOn(ingest.NAME, "d-2"),
								{ id: "d-2" },
								other,
							),
						);
						yield* runService(
							smsSend,
							{ destination: "bob", text: "BOB-SENT" },
							bob,
							store,
						);
						const bobs = flowOn(triage.NAME, "c-2");
						yield* run(chat, bobs, { id: "c-2", agent: "support" }, other);
						yield* store.append([
							{
								entityId: `${bobs}/inbox`,
								facts: [
									{
										type: "message_received",
										name: "message",
										payload: { text: "ADA-GUEST" },
										from: userParty(person),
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
											summary: "Everybody was told.",
										},
										by: userParty(person),
										whose: [],
									},
								],
							},
						]);

						const tables = yield* store.sql<{
							readonly name: string;
						}>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;
						const words = Effect.fn(function* () {
							const found: string[] = [];
							for (const { name } of tables) {
								const rows = yield* store.sql<{
									readonly text: string;
								}>`SELECT t::text AS text FROM ${store.sql(name)} AS t`;
								for (const { text } of rows) {
									for (const [word] of text.matchAll(/ADA-[A-Z]+/g)) {
										found.push(`${name} ${word}`);
									}
								}
							}
							return [...new Set(found)].sort();
						});
						const ofBob = Effect.fn(function* () {
							const found: string[] = [];
							for (const { name } of tables) {
								const rows = yield* store.sql<{
									readonly text: string;
								}>`SELECT t::text AS text FROM ${store.sql(name)} AS t
									WHERE strpos(t::text, ${other}) > 0 OR strpos(t::text, 'BOB-') > 0`;
								found.push(...rows.map(({ text }) => `${name} ${text}`));
							}
							return found.sort();
						});
						const naming = Effect.fn(function* () {
							const found: string[] = [];
							for (const { name } of tables) {
								const rows =
									yield* store.sql`SELECT 1 FROM ${store.sql(name)} AS t WHERE strpos(t::text, ${person}) > 0 LIMIT 1`;
								if (rows.length > 0) found.push(name);
							}
							return found;
						});
						expect(
							new Set((yield* words()).map((at) => at.split(" ")[1])),
						).toEqual(
							new Set([
								"ADA-ANSWERED",
								"ADA-ASKED",
								"ADA-DECLINED",
								"ADA-GUEST",
								"ADA-NAMED",
								"ADA-NOTED",
								"ADA-QUERIED",
								"ADA-REFUNDED",
								"ADA-SENT",
								"ADA-TITLE",
								"ADA-TOLD",
								"ADA-TYPED",
								"ADA-WHY",
								"ADA-WROTE",
							]),
						);
						yield* put(person, PNG);
						yield* put(other, PNG);
						yield* store.sql`INSERT INTO "session" (id, token, "userId", "expiresAt", "updatedAt") VALUES ('s-1', 'token', ${person}, now(), now())`;
						yield* store.sql`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k-1', ${person}, 'ADA-KEYED', 'hash')`;
						yield* store.sql`INSERT INTO "verification" (id, identifier, value, "expiresAt", "updatedAt") VALUES ('v-1', ${`${person}@example.com`}, 'code', now(), now())`;

						yield* store.sql`INSERT INTO "account" (id, "accountId", "providerId", "userId", password, "updatedAt") VALUES ('w-1', ${person}, 'credential', ${person}, 'hash', now())`;
						const before = yield* ofBob();
						expect(new Set(before.map((at) => at.split(" ")[0]))).toEqual(
							new Set([
								"document_chunk",
								"document_index",
								"facts",
								"instances",
								"note",
								"person_streams",
								"user",
							]),
						);

						const waysIn = store.sql<{
							readonly left: number;
						}>`SELECT ((SELECT count(*) FROM "session") + (SELECT count(*) FROM "account") + (SELECT count(*) FROM "apiKey") + (SELECT count(*) FROM "verification"))::int AS left`;
						const on = (at: PostgresStore) =>
							runService(erasePerson, { person }, root, at);
						const call = on(store);
						const users = store.sql<{
							readonly id: string;
						}>`SELECT id FROM "user" ORDER BY id`;
						const everybody = [person, other, "root"].sort();

						const late = Effect.gen(function* () {
							expect(yield* waysIn).toEqual([{ left: 0 }]);
							yield* runService(
								addNote,
								{ id: "n-9", text: "ADA-LATE" },
								caller,
								store,
							);
							yield* runService(
								add,
								{ id: "0-late", title: "ADA-LATE", text: "ADA-LATE" },
								caller,
								store,
							);
							yield* run(chat, flowOn(triage.NAME, "0-late"), {
								id: "0-late",
								agent: "support",
							});
						});
						const running = yield* exclusive(
							store.sql,
							chatId,
							on(asErased(store, () => Effect.runPromise(late))).pipe(
								replaceGateway(erase, () => Effect.succeed(0)),
							),
						);
						if (running._tag === "None") throw new Error("a lock was held");
						const waiting = [{ id: `${bobs}/inbox` }];
						const kept = [{ id: "agent:shared" }];
						expect(running.value).toMatchObject({
							state: "unfinished",
							whenOver: waiting,
							kept,
							erased: { sessions: 1, keys: 1, accounts: 0, note: 2 },
						});
						expect(running.value.left.map(({ id }) => id)).toContain(chatId);
						for (const { id } of running.value.left) {
							expect(id).toContain("c-1");
						}
						expect((yield* users).map(({ id }) => id)).toEqual(everybody);
						expect((yield* words()).join()).not.toMatch(/ADA-LATE|ADA-NOTED/);

						const stopped = yield* call.pipe(
							replaceGateway(erase, () => Effect.fail("the store is down")),
						);
						expect(stopped).toMatchObject({
							state: "unfinished",
							left: [{ id: "files", why: "the store is down" }],
							erased: { "flows ended": 1, files: 0, accounts: 0 },
						});
						expect((yield* users).map(({ id }) => id)).toEqual(everybody);
						expect(yield* objectsOf(person)).toBe(1);
						expect(yield* words()).toEqual([
							"facts ADA-GUEST",
							"user ADA-NAMED",
						]);

						const finished = yield* call;
						expect(finished).toMatchObject({
							state: "erased",
							left: [],
							whenOver: waiting,
							kept,
							erased: { files: 1, accounts: 1, sessions: 0, keys: 0 },
						});
						expect(finished.whenOver).toHaveLength(1);
						expect(finished.kept).toHaveLength(1);
						expect((yield* users).map(({ id }) => id)).toEqual(
							[other, "root"].sort(),
						);
						expect(yield* words()).toEqual(["facts ADA-GUEST"]);
						expect(yield* objectsOf(person)).toBe(0);
						expect(yield* objectsOf(other)).toBe(1);
						expect(yield* ofBob()).toEqual(before);

						yield* endFlow(store, bobs, { reason: "it is over" });
						const over = yield* call;
						expect(over).toMatchObject({
							state: "erased",
							whenOver: [],
							erased: { "facts emptied": 1, accounts: 0 },
						});
						expect(yield* words()).toEqual([]);
						const again = yield* call;
						expect(again.state).toBe("erased");
						expect(new Set(Object.values(again.erased))).toEqual(new Set([0]));
						expect(
							JSON.stringify([running.value, stopped, finished, over, again]),
						).not.toContain("ADA-");
						expect(yield* naming()).toEqual([
							"document_index",
							"facts",
							"instances",
							"meaning_index",
							"memory",
							"person_streams",
						]);
						yield* erase(other);
					}),
				),
			);
		}),
	60_000,
);
