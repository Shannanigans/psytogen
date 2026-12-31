import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type PostgresStore,
	postgresStore,
	runService,
	type Store,
	scriptedModel,
	signal,
	startFlow,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.ts";
import { agentType } from "../../src/agent-type.ts";
import {
	AGENT_VERSIONS,
	agentId,
	NAME,
	optionsOf,
	post,
	sentBy,
	TEST_MODEL,
} from "../fixtures/agent-type.ts";

const subject = agentType(
	NAME,
	optionsOf(
		{ [TEST_MODEL]: scriptedModel([]) },
		{
			BUDGET: undefined,
			SUMMARY_BUDGET: undefined,
			SEGMENTS: undefined,
			TURNS: 2,
			RECENT: 2,
			MESSAGE_WITHIN: undefined,
			REPLY_WITHIN: undefined,
			DELEGATIONS: undefined,
			OUTPUT_TOKENS: undefined,
			MAX_ASK_FILE_BYTES: undefined,
		},
	),
);
const FLOW_ID = `${NAME}:c-1`;
const STARTER = "ada";

const sent = (store: Store, name: string, payload: unknown) =>
	name === "message"
		? runService(
				post,
				{ ...(payload as { text: string }), to: `flow:${FLOW_ID}` },
				{ source: "command", user: { id: STARTER } },
				store,
			)
		: signal(store, subject, FLOW_ID, name, payload).pipe(sentBy(STARTER));

const SIGNALS: ReadonlyArray<readonly [name: string, payload: unknown]> = [
	["message", { text: "Hi" }],
	["end", {}],
];

const WORKER = fileURLToPath(
	new URL("./agent-type.worker.ts", import.meta.url),
);

const SIGN_MS = 30_000;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const onStore = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
) => Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

const kinds = async (url: string, id: string): Promise<string[]> =>
	(await onStore(url, (store) => store.load(id))).map((fact) =>
		fact.kind === "step_completed"
			? `step ${fact.payload.step}`
			: fact.kind === "step_started"
				? `started ${fact.payload.step}`
				: fact.kind,
	);

async function waitingFor(
	url: string,
	name: string,
	answered: ReadonlySet<number>,
): Promise<number | undefined> {
	const facts = await onStore(url, (store) => store.load(FLOW_ID));
	let open: { seq: number; payload: Record<string, unknown> } | undefined;
	for (const fact of facts) {
		if (fact.kind === "wait_started") {
			open = { seq: fact.seq, payload: fact.payload };
		} else if (
			fact.kind === "wait_ended" &&
			open?.payload.name === fact.payload.name
		) {
			open = undefined;
		}
	}
	if (open === undefined || answered.has(open.seq)) return undefined;
	const or = Array.isArray(open.payload.or) ? open.payload.or : [];
	return [open.payload.name, ...or].includes(name) ? open.seq : undefined;
}

async function answer(url: string, over: () => boolean): Promise<void> {
	const answered = new Set<number>();
	for (const [name, payload] of SIGNALS) {
		let at = await waitingFor(url, name, answered);
		while (at === undefined) {
			if (over()) return;
			await sleep(100);
			at = await waitingFor(url, name, answered);
		}
		answered.add(at);
		await onStore(url, (store) => sent(store, name, payload));
	}
}

async function exited(
	exit: Promise<number | null>,
	ms: number,
	which = "second",
): Promise<number | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() =>
				reject(
					new Error(
						`the ${which} worker did not stop within ${ms} ms: ${NAME} still waits; next: list each signal a person sends it in SIGNALS`,
					),
				),
			ms,
		);
	});
	try {
		return await Promise.race([exit, late]);
	} finally {
		clearTimeout(timer);
	}
}

function worker(
	url: string,
	name: string,
	mode: "start" | "resume",
	env: Record<string, string> = {},
) {
	const child = spawn(process.execPath, [WORKER], {
		env: {
			...process.env,
			...env,
			DATABASE_URL: url,
			WORKER: name,
			MODE: mode,
		},
		stdio: "inherit",
	});
	const exit = new Promise<number | null>((resolve) =>
		child.on("exit", (code) => resolve(code)),
	);
	return { child, exit };
}

const configured = (store: PostgresStore) =>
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
					by: "admin",
				},
			],
			versions: AGENT_VERSIONS,
		},
	]);

describe(`${NAME} across a kill`, () => {
	test(
		"killed while it waits for the first message and resumed: one configure, one turn, one end",
		async () => {
			await withTestDatabase(async (url) => {
				await onStore(url, (store) =>
					Effect.andThen(store.setup, configured(store)),
				);
				const workers: ReturnType<typeof worker>[] = [];
				try {
					const first = worker(url, "w1", "start");
					workers.push(first);
					const end = Date.now() + SIGN_MS;
					while (!(await kinds(url, FLOW_ID)).includes("wait_started")) {
						if (Date.now() > end) throw new Error("the wait never started");
						await sleep(100);
					}
					first.child.kill("SIGKILL");
					await first.exit;
					const second = worker(url, "w2", "resume");
					workers.push(second);
					let over = false;
					const sending = answer(url, () => over);
					try {
						expect(await exited(second.exit, SIGN_MS)).toBe(0);
					} finally {
						over = true;
						await sending;
					}
					const journal = await kinds(url, FLOW_ID);
					expect(journal.filter((k) => k === "step configure")).toHaveLength(1);
					expect(journal.filter((k) => k === "step turn-1-1")).toHaveLength(1);
					expect(journal.filter((k) => k === "flow_completed")).toHaveLength(1);
				} finally {
					for (const { child, exit } of workers) {
						child.kill("SIGKILL");
						await exit;
					}
				}
			});
		},
		SIGN_MS * 2 + 20_000,
	);

	test(
		"killed between its summary and its close and resumed: one summary, asked of the model once, and the close hands it on",
		async () => {
			await withTestDatabase(async (url) => {
				await onStore(url, (store) =>
					Effect.gen(function* () {
						yield* store.setup;
						yield* configured(store);
						yield* startFlow(store, {
							id: FLOW_ID,
							flow: subject,
							input: { id: "c-1", agent: "support" },
							by: userParty(STARTER),
						});
						for (const [name, payload] of [
							["message", { text: "Hi" }],
							["message", { text: "Hi again" }],
							["end", { after: "the close" }],
						] as const) {
							yield* sent(store, name, payload);
						}
					}),
				);
				const scratch = mkdtempSync(join(tmpdir(), "kill-summary-"));
				const calls = join(scratch, "calls");
				const workers: ReturnType<typeof worker>[] = [];
				try {
					const first = worker(url, "w1", "resume", {
						KILL_AFTER: "summary",
					});
					workers.push(first);
					expect(await exited(first.exit, SIGN_MS, "first")).toBeNull();
					const killed = await kinds(url, FLOW_ID);
					expect(killed.filter((k) => k === "step summary")).toHaveLength(1);
					expect(killed).not.toContain("step close");
					const second = worker(url, "w2", "resume", { CALLS: calls });
					workers.push(second);
					expect(await exited(second.exit, SIGN_MS)).toBe(0);
					const journal = await kinds(url, FLOW_ID);
					expect(journal.filter((k) => k === "started summary")).toHaveLength(
						1,
					);
					expect(journal.filter((k) => k === "step summary")).toHaveLength(1);
					expect(journal.filter((k) => k === "step close")).toHaveLength(1);
					expect(readFileSync(calls, "utf8")).toBe("0");
					const next = await onStore(url, (store) =>
						store.load(`${FLOW_ID}#2`),
					);
					expect(next[0]?.payload).toMatchObject({
						input: { summary: "They said hello twice." },
					});
					expect(next.map((fact) => fact.kind)).toContain("flow_completed");
				} finally {
					for (const { child, exit } of workers) {
						child.kill("SIGKILL");
						await exit;
					}
					rmSync(scratch, { recursive: true, force: true });
				}
			});
		},
		SIGN_MS * 2 + 20_000,
	);
});
