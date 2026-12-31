import { randomUUID } from "node:crypto";
import {
	type Calling,
	requestAt,
	runFlow,
	runService,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { expect, test, vi } from "vitest";
import { entityId } from "../../src/modules/Acceptance/facts.ts";
import { POLICIES_OWED } from "../../src/modules/Acceptance/gate.ts";
import { accept } from "../../src/modules/Acceptance/services/accept.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../src/modules/Agent/facts.ts";
import { createAuth } from "../../src/modules/Auth/auth.ts";
import { hashOf } from "../../src/modules/Auth/keys.ts";
import { callerStatement, roleOf } from "../../src/modules/Auth/repository.ts";
import { answer } from "../../src/modules/Auth/services/answer.ts";
import { testDeps } from "../../src/modules/Order/deps.ts";
import { definition, NAME } from "../../src/modules/Order/flows/triage.ts";
import { triageSend } from "../../src/modules/Order/services/triageSend.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import {
	TEST_MODEL,
	withTestModel,
} from "../../src/providers/models/models.ts";
import {
	mountStore,
	openStore,
	ran,
} from "../../src/providers/offers/offers.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

vi.mock("../../src/modules/Policies/policies.ts", () => {
	const versions = [
		{
			version: 1,
			from: "2026-01-01",
			text: "text",
			hash: "hash 1",
			askAgain: false,
		},
	];
	return {
		terms: { name: "terms", asks: "acceptance", versions },
		news: { name: "news", asks: "consent", versions },
	};
});

vi.mock("../../src/modules/Order/flows/triage.tools.ts", async (original) => {
	const { agentTool } = await import("@psytogen/flow");
	const { accept: offered } = await import(
		"../../src/modules/Acceptance/services/accept.ts"
	);
	const rules = await import("../../src/modules/Acceptance/rule.ts");
	const tools =
		await original<
			typeof import("../../src/modules/Order/flows/triage.tools.ts")
		>();
	return {
		...tools,
		TOOLS: [...tools.TOOLS, agentTool(offered, roleOf, { approval: true })],
		RULES: { ...tools.RULES, accept: rules.mayAnswer },
	};
});

const answering = (policy: string) => ({ policies: [{ policy, version: 1 }] });

test("over MCP, by a session and by a key, whoever owes terms is told so by a tool anyone may call, and answered once they accept", () =>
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
		try {
			const base = await app.listen({ port: 0, host: "127.0.0.1" });
			const signUp = await signedUp(app, pool, {
				email: "ada@example.com",
				password: "a-long-enough-password",
				name: "Ada",
			});
			const key = `an-obviously-fake-key-${randomUUID()}`;
			await pool.query(
				`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ($1, $2, 'k', $3)`,
				[randomUUID(), signUp.json().user.id, hashOf(key)],
			);
			const cookie = signUp.cookies
				.map((each) => `${each.name}=${each.value}`)
				.join("; ");
			const lookedUp = async (headers: Record<string, string>) => {
				const answered = await fetch(new URL("/mcp", base), {
					method: "POST",
					headers: {
						"content-type": "application/json",
						accept: "application/json, text/event-stream",
						...headers,
					},
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: 1,
						method: "tools/call",
						params: { name: "order_lookup", arguments: { id: "one" } },
					}),
				});
				const { result } = (await answered.json()) as {
					result: { isError?: boolean; content: { text: string }[] };
				};
				return [result.isError === true, result.content[0]?.text];
			};
			const both = [{ cookie }, { authorization: `Bearer ${key}` }];
			for (const headers of both) {
				expect(await lookedUp(headers)).toEqual([
					true,
					expect.stringContaining("a policy in force is not accepted yet"),
				]);
			}
			const accepted = await app.inject({
				method: "POST",
				url: "/trpc/acceptance.accept",
				headers: { cookie },
				payload: answering("terms"),
			});
			expect(accepted.statusCode).toBe(200);
			for (const headers of both) {
				expect(await lookedUp(headers)).toEqual([false, '{"id":"one"}']);
			}
		} finally {
			await app.close();
			await endPool(pool);
		}
	}));

test("an agent's call to accept records nothing: it is put to the person it acts for, who cannot grant it while they owe terms, and is recorded as theirs once they do", () =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { store } = yield* openStore(url, registrations, {
						callerStatement,
					});
					const id = `ada-${randomUUID()}`;
					yield* store.sql`INSERT INTO "user" (id, name, email, "updatedAt") VALUES (${id}, 'Ada', ${`${id}@example.com`}, now())`;
					const them: Calling = {
						source: "trpc",
						address: TEST_ADDRESS,
						user: { id, role: null },
					};
					yield* store.append([
						{
							entityId: agentId("support"),
							facts: [
								{
									type: "AgentConfigured",
									id: "support",
									persona: "You help.",
									model: TEST_MODEL,
									tools: ["accept"],
									callers: ["signed-in"],
									by: "admin",
								},
							],
							versions: agentVersions,
						},
					]);
					const model = scriptedModel([
						{
							tool: {
								name: "access",
								input: {
									name: "accept",
									input: answering("news"),
									why: "Asked.",
								},
							},
						},
						{ text: "Done." },
					]);
					const talk = definition(
						testDeps({ models: withTestModel(model), pages: new Map() }),
					);
					const said = randomUUID();
					const at = `${NAME}:${said}`;
					const run = Effect.result(
						runFlow(talk, {
							store,
							id: at,
							input: { id: said, agent: "support" },
							worker: "test",
							by: userParty(id),
						}),
					);
					yield* run;
					yield* runService(
						triageSend,
						{ id: said, payload: { text: "Say yes to the news." } },
						them,
						store,
					);
					yield* run;
					const request = requestAt(at, "turn-1-1/access");
					expect((yield* store.load(request))[0]?.payload).toMatchObject({
						opened: { may: [userParty(id)] },
					});
					const recorded = Effect.map(store.load(entityId(id)), (facts) =>
						facts.map(({ kind, payload }) => [kind, payload.policy]),
					);
					expect(yield* recorded).toEqual([]);
					const granted = ran(answer, { request, granted: true }, them);
					expect(yield* Effect.flip(granted)).toMatchObject({
						code: POLICIES_OWED,
					});
					yield* run;
					expect(yield* recorded).toEqual([]);

					yield* ran(accept, answering("terms"), them);
					yield* granted;
					yield* run;
					expect(yield* recorded).toEqual([
						["PolicyAccepted", "terms"],
						["PolicyAccepted", "news"],
					]);
				}),
			),
		),
	));
