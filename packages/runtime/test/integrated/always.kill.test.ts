import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
	type Calling,
	ipOf,
	type PostgresStore,
	postgresStore,
	runFlow,
	runService,
	startFlow,
	userParty,
} from "@psytogen/flow";
import { SENDER, SUMMARY } from "@psytogen/runtime";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.ts";
import { agentType } from "../../src/agent-type.ts";
import {
	AGENT,
	AGENT_VERSIONS,
	agentId,
	atAgentId,
	entityId,
	LOOK,
	NAME,
	ORDER,
	optionsOf,
	post,
	REFUSED,
	TEST_MODEL,
	tick,
} from "../fixtures/agent-type.ts";

const HOOK = "outside:Hooks.github/acme";

const CALLERS: Readonly<Record<string, Calling>> = {
	ada: { source: "command", user: { id: "ada" } },
	bob: { source: "command", user: { id: "bob" } },
	hook: {
		source: "http",
		address: ipOf({ ip: "192.0.2.1" }),
		user: undefined,
		outside: HOOK,
	},
};

const WORKER = fileURLToPath(new URL("./always.worker.ts", import.meta.url));

const SIGN_MS = 30_000;

const onStore = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
) => Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

function worker(url: string, env: Record<string, string>) {
	const child = spawn(process.execPath, [WORKER], {
		env: { ...process.env, ...env, DATABASE_URL: url },
		stdio: ["ignore", "pipe", "inherit"],
	});
	const asked: string[] = [];
	let rest = "";
	child.stdout.on("data", (chunk: Buffer) => {
		const lines = (rest + chunk.toString()).split("\n");
		rest = lines.pop() ?? "";
		for (const line of lines) {
			if (line.startsWith("asked ")) asked.push(line.slice("asked ".length));
		}
	});
	const exit = new Promise<number | null>((resolve) =>
		child.on("exit", (code) => resolve(code)),
	);
	return { child, exit, asked };
}

const within = async (exit: Promise<number | null>, ms: number) => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Error(`the worker did not stop within ${ms} ms`)),
			ms,
		);
	});
	try {
		return await Promise.race([exit, late]);
	} finally {
		clearTimeout(timer);
	}
};

const prepared = (url: string, role: string | null) =>
	onStore(url, (store) =>
		Effect.andThen(
			store.setup,
			store.append([
				{
					entityId: agentId("support"),
					facts: [
						{
							type: "AgentConfigured",
							id: "support",
							persona: "You help.",
							model: TEST_MODEL,
							tools: ["lookup"],
							callers: ["signed-in"],
							role,
							by: "admin",
						},
					],
					versions: AGENT_VERSIONS,
				},
				{
					entityId: entityId(ORDER),
					facts: [{ type: "OrderCreated", by: "ada" }],
				},
			]),
		),
	);

const sent = (
	url: string,
	messages: ReadonlyArray<readonly [who: string, text: string]>,
) =>
	onStore(url, (store) =>
		Effect.forEach(
			messages,
			([who, text]) =>
				who === "timer"
					? runFlow(tick, {
							store,
							id: "Clock.tick:t1",
							input: { text },
							worker: "test",
							by: "user:ops",
						})
					: runService(post, { text }, CALLERS[who] as Calling, store),
			{ discard: true },
		),
	);

const settled = (url: string) =>
	onStore(
		url,
		(store) =>
			store.sql<{
				n: number;
			}>`select count(*)::int as n from instances where flow = ${NAME} and (state <> 'waiting' or due is not null) and state not in ('closed', 'completed')`,
	);

const killed = async (
	url: string,
	acts: string,
	first: readonly unknown[],
	second: readonly unknown[],
) => {
	const workers: ReturnType<typeof worker>[] = [];
	try {
		const one = worker(url, {
			WORKER: "w1",
			ACTS: acts,
			MODE: "start",
			KILL_AFTER: "turn-1-1",
			SCRIPT: JSON.stringify(first),
		});
		workers.push(one);
		expect(await within(one.exit, SIGN_MS)).toBeNull();
		const two = worker(url, {
			WORKER: "w2",
			ACTS: acts,
			MODE: "resume",
			SCRIPT: JSON.stringify(second),
		});
		workers.push(two);
		const since = Date.now();
		while (
			two.asked.length < second.length ||
			((await settled(url))[0]?.n ?? 1) > 0
		) {
			if (Date.now() - since > SIGN_MS) {
				throw new Error(`the agent did not wait again within ${SIGN_MS} ms`);
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		return { first: one.asked, second: two.asked };
	} finally {
		for (const { child, exit } of workers) {
			child.kill("SIGKILL");
			await exit;
		}
	}
};

const read = (url: string) =>
	onStore(url, (store) =>
		Effect.all({
			rows: store.sql<{
				id: string;
			}>`select id from instances where id like 'agent:%' order by id`,
			inboxes: store.sql<{
				entity_id: string;
				from: string;
				text: string;
			}>`select entity_id, payload->>'from' as from, payload->'payload'->>'text' as text from facts where entity_id like '%/inbox' and entity_id not like 'agent:%' order by entity_id, seq`,
			asks: store.sql<{
				entity_id: string;
				step: string;
				n: number;
			}>`select entity_id, payload->>'step' as step, count(*)::int as n from facts where entity_id like 'agent:support%' and kind = 'step_completed' and payload->>'step' ~ '^(turn|reply)-' group by 1, 2 order by 1, 2`,
			failed: store.sql<{
				n: number;
			}>`select count(*)::int as n from facts where kind in ('run_failed', 'flow_failed', 'flow_held')`,
		}),
	);

const lookup = { tool: { name: "lookup", input: { id: ORDER } } };

describe(`${NAME} always on, across a kill`, () => {
	test(
		"acting for itself: a person's, an outside system's and a timer's messages, each sent as to any party before it starts, meet in one context over a worker killed after the first ask; each asked once, answered once to its sender where it has an inbox, the close summarising the one context, one thread",
		async () => {
			await withTestDatabase(async (url) => {
				await prepared(url, "admin");
				await sent(url, [
					["ada", "a-one"],
					["hook", "o-one"],
					["timer", "t-one"],
				]);
				const asked = await killed(
					url,
					"itself",
					[{ text: "A1" }],
					[lookup, { text: "O1" }, { text: "S1" }, { text: "T1" }],
				);
				const facts = await read(url);
				console.log(
					`always-on receipt (itself): ${JSON.stringify({ ...facts, asked })}`,
				);
				expect(asked.first).toHaveLength(1);
				expect(asked.second).toHaveLength(4);
				expect(asked.second[2]).toContain(JSON.stringify(SUMMARY.ask));
				for (const text of [
					SENDER.said("user:ada", "a-one"),
					"A1",
					SENDER.said(HOOK, "o-one"),
					"O1",
					SENDER.said("flow:Clock.tick:t1", "t-one"),
				]) {
					expect(asked.second[3]).toContain(JSON.stringify(text));
				}
				expect(asked.second[1]).toContain('"open":true');
				expect(facts.rows.map((row) => row.id)).toEqual([AGENT, `${AGENT}#2`]);
				expect(facts.inboxes).toEqual([
					{ entity_id: `${HOOK}/inbox`, from: AGENT, text: "O1" },
					{ entity_id: "user:ada/inbox", from: AGENT, text: "A1" },
				]);
				expect(facts.asks).toEqual([
					{ entity_id: AGENT, step: "reply-1", n: 1 },
					{ entity_id: AGENT, step: "reply-2", n: 1 },
					{ entity_id: AGENT, step: "turn-1-1", n: 1 },
					{ entity_id: AGENT, step: "turn-2-1", n: 1 },
					{ entity_id: AGENT, step: "turn-2-1/lookup", n: 1 },
					{ entity_id: AGENT, step: "turn-2-2", n: 1 },
					{ entity_id: `${AGENT}#2`, step: "turn-1-1", n: 1 },
				]);
				expect(facts.failed).toEqual([{ n: 0 }]);
			});
		},
		SIGN_MS * 2 + 20_000,
	);

	test(
		"acting for the sender: Ada, Bob, Ada over a worker killed after the first ask; each asked in their own context alone and answered once to them, a tool for Bob refused what Ada's order holds, one thread",
		async () => {
			await withTestDatabase(async (url) => {
				await prepared(url, null);
				await sent(url, [
					["ada", "a-one"],
					["bob", "b-one"],
					["ada", "a-two"],
				]);
				const asked = await killed(
					url,
					"sender",
					[lookup],
					[{ text: "A1" }, lookup, { text: "B1" }, { text: "A2" }],
				);
				const facts = await read(url);
				console.log(
					`always-on receipt (sender): ${JSON.stringify({ ...facts, asked })}`,
				);
				expect(asked.first).toHaveLength(1);
				expect(asked.second).toHaveLength(4);
				const [adaFirst, bobFirst, bobSecond, adaSecond] = asked.second as [
					string,
					string,
					string,
					string,
				];
				expect(adaFirst).toContain('"open":true');
				expect(bobSecond).toContain(REFUSED.reason(ORDER));
				for (const call of [bobFirst, bobSecond]) {
					expect(call).not.toMatch(/a-one|a-two|A1|open/);
				}
				for (const call of [adaFirst, adaSecond, ...asked.first]) {
					expect(call).not.toMatch(/b-one|B1/);
				}
				for (const text of ["a-one", "A1", "a-two"]) {
					expect(adaSecond).toContain(text);
				}
				expect(facts.rows.map((row) => row.id)).toEqual([AGENT, `${AGENT}#2`]);
				expect(facts.inboxes).toEqual([
					{ entity_id: "user:ada/inbox", from: AGENT, text: "A1" },
					{ entity_id: "user:ada/inbox", from: AGENT, text: "A2" },
					{ entity_id: "user:bob/inbox", from: AGENT, text: "B1" },
				]);
				expect(
					facts.asks.map(
						({ entity_id, step, n }) => `${entity_id} ${step} ${n}`,
					),
				).toEqual([
					`${AGENT} reply-1 1`,
					`${AGENT} reply-2 1`,
					`${AGENT} turn-1-1 1`,
					`${AGENT} turn-1-1/lookup 1`,
					`${AGENT} turn-1-2 1`,
					`${AGENT} turn-2-1 1`,
					`${AGENT} turn-2-1/lookup 1`,
					`${AGENT} turn-2-2 1`,
					`${AGENT}#2 reply-1 1`,
					`${AGENT}#2 turn-1-1 1`,
				]);
				expect(facts.failed).toEqual([{ n: 0 }]);
			});
		},
		SIGN_MS * 2 + 20_000,
	);

	const CONVERSATIONS = { ada: `${NAME}:c-ada`, bob: `${NAME}:c-bob` };

	const phase = async (url: string, on: string, calls: number) => {
		const env = { ACTS: "sender", MODE: "resume", TURNS: "4" };
		const cut = worker(url, {
			...env,
			WORKER: `cut-${on}`,
			KILL_ON: on,
			KILL_AFTER: "turn-1-1",
		});
		try {
			expect(await within(cut.exit, SIGN_MS)).toBeNull();
		} finally {
			cut.child.kill("SIGKILL");
			await cut.exit;
		}
		const resumed = worker(url, { ...env, WORKER: `on-${on}` });
		try {
			const since = Date.now();
			while (
				resumed.asked.length < calls ||
				((await settled(url))[0]?.n ?? 1) > 0
			) {
				if (Date.now() - since > SIGN_MS) {
					throw new Error(`${on} did not wait again within ${SIGN_MS} ms`);
				}
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		} finally {
			resumed.child.kill("SIGKILL");
			await resumed.exit;
		}
		return [...cut.asked, ...resumed.asked];
	};

	test(
		"one agent type started once at agent:support and as Ada's and Bob's conversations, all three alive: a worker killed mid-turn in each and another resuming; each message answered once in its own memory, no model call made twice, Bob's message to Ada's conversation passed over; the agent's answers in its senders' inboxes, a conversation's in none",
		async () => {
			await withTestDatabase(async (url) => {
				await prepared(url, null);
				const definition = agentType(NAME, {
					...optionsOf(
						{ [TEST_MODEL]: { call: () => Effect.die("") } },
						atAgentId("sender").limits,
					),
					...atAgentId("sender"),
				});
				await onStore(url, (store) =>
					Effect.forEach(
						[
							[AGENT, "admin", "support"],
							[CONVERSATIONS.ada, "ada", "c-ada"],
							[CONVERSATIONS.bob, "bob", "c-bob"],
						] as const,
						([id, by, at]) =>
							startFlow(store, {
								flow: definition,
								id,
								input: { id: at, agent: "support" },
								by: userParty(by),
							}),
						{ discard: true },
					),
				);
				const say = (who: string, to: string, text: string) =>
					onStore(url, (store) =>
						runService(post, { text, to }, CALLERS[who] as Calling, store),
					);
				await say("ada", AGENT, `agent-a1 ${LOOK}`);
				await say("bob", AGENT, "agent-b1");
				const asked = await phase(url, AGENT, 2);
				await say("ada", `flow:${CONVERSATIONS.ada}`, `conv-a1 ${LOOK}`);
				await say("bob", `flow:${CONVERSATIONS.ada}`, "intruder");
				asked.push(...(await phase(url, CONVERSATIONS.ada, 1)));
				await say("bob", `flow:${CONVERSATIONS.bob}`, `conv-b1 ${LOOK}`);
				asked.push(...(await phase(url, CONVERSATIONS.bob, 1)));
				const facts = await onStore(url, (store) =>
					Effect.all({
						rows: store.sql<{
							id: string;
							state: string;
						}>`select id, state from instances where flow = ${NAME} order by id`,
						inboxes: store.sql<{
							entity_id: string;
							from: string;
							text: string;
						}>`select entity_id, payload->>'from' as from, payload->'payload'->>'text' as text from facts where entity_id like 'user:%/inbox' order by entity_id, seq`,
						steps: store.sql<{
							entity_id: string;
							step: string;
							n: number;
						}>`select entity_id, payload->>'step' as step, count(*)::int as n from facts where kind = 'step_completed' and payload->>'step' ~ '^(turn|reply|passed)-' group by 1, 2 order by 1, 2`,
						passed: store.sql<{
							result: string;
						}>`select payload->>'result' as result from facts where entity_id = ${CONVERSATIONS.ada} and payload->>'step' = 'passed-2' and kind = 'step_completed'`,
						failed: store.sql<{
							n: number;
						}>`select count(*)::int as n from facts where kind in ('run_failed', 'flow_failed', 'flow_held')`,
					}),
				);
				console.log(`one loop receipt: ${JSON.stringify({ ...facts, asked })}`);
				expect(
					facts.rows.map(({ id, state }) => `${id} ${state}`).sort(),
				).toEqual(
					[
						`${CONVERSATIONS.ada} waiting`,
						`${CONVERSATIONS.bob} waiting`,
						`${AGENT} waiting`,
					].sort(),
				);
				expect(asked).toHaveLength(7);
				expect(new Set(asked).size).toBe(7);
				const memories = {
					"agent-a1": ["agent-b1", "conv-"],
					"agent-b1": ["agent-a1", "conv-"],
					"conv-a1": ["agent-", "conv-b1", "intruder"],
					"conv-b1": ["agent-", "conv-a1"],
				};
				for (const call of asked) {
					const [own, others] = Object.entries(memories).find(([mark]) =>
						call.includes(mark),
					) ?? ["none", []];
					expect(own, call).not.toBe("none");
					for (const other of others) expect(call, own).not.toContain(other);
				}
				expect(
					asked.find(
						(call) => call.includes("conv-a1") && call.includes('"open":true'),
					),
				).toBeDefined();
				expect(
					asked.find(
						(call) =>
							call.includes("conv-b1") && call.includes(REFUSED.reason(ORDER)),
					),
				).toBeDefined();
				expect(facts.passed).toEqual([
					{
						result:
							"passed over: a conversation takes its starter's messages alone",
					},
				]);
				expect(
					facts.inboxes.map(({ entity_id, from }) => [entity_id, from]),
				).toEqual([
					["user:ada/inbox", AGENT],
					["user:bob/inbox", AGENT],
				]);
				expect(
					facts.steps
						.map(({ entity_id, step, n }) => `${entity_id} ${step} ${n}`)
						.sort(),
				).toEqual(
					[
						`${CONVERSATIONS.ada} passed-2 1`,
						`${CONVERSATIONS.ada} turn-1-1 1`,
						`${CONVERSATIONS.ada} turn-1-1/lookup 1`,
						`${CONVERSATIONS.ada} turn-1-2 1`,
						`${CONVERSATIONS.bob} turn-1-1 1`,
						`${CONVERSATIONS.bob} turn-1-1/lookup 1`,
						`${CONVERSATIONS.bob} turn-1-2 1`,
						`${AGENT} reply-1 1`,
						`${AGENT} reply-2 1`,
						`${AGENT} turn-1-1 1`,
						`${AGENT} turn-1-1/lookup 1`,
						`${AGENT} turn-1-2 1`,
						`${AGENT} turn-2-1 1`,
					].sort(),
				);
				expect(facts.failed).toEqual([{ n: 0 }]);
			});
		},
		SIGN_MS * 7 + 20_000,
	);
});
