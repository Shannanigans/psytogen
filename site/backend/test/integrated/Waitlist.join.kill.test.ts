import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
	flowOn,
	type PostgresStore,
	postgresStore,
	startFlow,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/Waitlist/deps.ts";
import { entityId } from "../../src/modules/Waitlist/facts.ts";
import { definition } from "../../src/modules/Waitlist/flows/join.ts";
import { withTestDatabase } from "../database.ts";

const ENTITY = "0123456789abcdef0123456789abcdef";

const subject = definition(testDeps());
const NAME = subject.name;
const FLOW_ID = flowOn(NAME, ENTITY);

const WORKER = fileURLToPath(new URL(`./${NAME}.worker.ts`, import.meta.url));

const SIGN_MS = 30_000;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

async function kinds(url: string, id: string): Promise<string[]> {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const table = await client.query("SELECT to_regclass('facts') AS t");
		if (table.rows[0]?.t === null) return [];
		const rows = await client.query(
			"SELECT kind FROM facts WHERE entity_id = $1 ORDER BY seq",
			[id],
		);
		return rows.rows.map((row) => String(row.kind));
	} finally {
		await client.end();
	}
}

const listed = (store: PostgresStore) =>
	store.sql`INSERT INTO "address" (id, email, address) VALUES (${ENTITY}, 'ada@example.org', 'ada@example.org')`;

const onStore = (
	url: string,
	use: (store: PostgresStore) => Effect.Effect<unknown, unknown>,
) => Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

async function exited(
	exit: Promise<number | null>,
	ms: number,
): Promise<number | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() =>
				reject(
					new Error(
						`the worker did not stop within ${ms} ms: ${NAME} did not complete`,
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

function worker(url: string, name: string, mode: "start" | "resume") {
	const child = spawn(process.execPath, [WORKER], {
		env: {
			...process.env,
			DATABASE_URL: url,
			WORKER: name,
			MODE: mode,
			ENTITY,
		},
		stdio: "inherit",
	});
	const exit = new Promise<number | null>((resolve) =>
		child.on("exit", (code) => resolve(code)),
	);
	return { child, exit };
}

async function endAll(workers: ReturnType<typeof worker>[]): Promise<void> {
	for (const { child, exit } of workers) {
		child.kill("SIGKILL");
		await exit;
	}
}

describe(`${NAME} across a kill`, () => {
	test(
		"a start recorded and the server killed before any worker ran it: the next worker records one fact and completes the flow once; one more worker changes nothing",
		async () => {
			await withTestDatabase(async (url) => {
				const workers: ReturnType<typeof worker>[] = [];
				try {
					await onStore(url, listed);
					await onStore(url, (store) =>
						startFlow(store, {
							flow: subject,
							id: FLOW_ID,
							input: { id: ENTITY },
						}),
					);
					expect(await kinds(url, FLOW_ID)).toEqual(["flow_started"]);
					for (const name of ["w1", "w2"]) {
						const resumed = worker(url, name, "resume");
						workers.push(resumed);
						expect(await exited(resumed.exit, SIGN_MS)).toBe(0);
					}
					expect(await kinds(url, entityId(ENTITY))).toEqual([
						"WaitlistJoined",
					]);
					expect(await kinds(url, FLOW_ID)).toEqual([
						"flow_started",
						"step_started",
						"step_completed",
						"flow_completed",
					]);
				} finally {
					await endAll(workers);
				}
			});
		},
		SIGN_MS * 2 + 20_000,
	);

	test(
		"a worker killed as soon as it has started the flow, wherever the kill lands: the next worker leaves one fact, one step_completed and one flow_completed",
		async () => {
			await withTestDatabase(async (url) => {
				const workers: ReturnType<typeof worker>[] = [];
				try {
					await onStore(url, listed);
					const first = worker(url, "w1", "start");
					workers.push(first);
					const end = Date.now() + SIGN_MS;
					while (!(await kinds(url, FLOW_ID)).includes("flow_started")) {
						if (Date.now() > end) throw new Error("the flow never started");
						await sleep(5);
					}
					first.child.kill("SIGKILL");
					await first.exit;
					const second = worker(url, "w2", "resume");
					workers.push(second);
					expect(await exited(second.exit, SIGN_MS)).toBe(0);
					expect(await kinds(url, entityId(ENTITY))).toEqual([
						"WaitlistJoined",
					]);
					const journal = await kinds(url, FLOW_ID);
					expect(journal.filter((k) => k === "step_completed")).toHaveLength(1);
					expect(journal.filter((k) => k === "flow_completed")).toHaveLength(1);
				} finally {
					await endAll(workers);
				}
			});
		},
		SIGN_MS * 2 + 20_000,
	);
});
