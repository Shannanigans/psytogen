import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
	flowOn,
	type PostgresStore,
	postgresStore,
	provideCaller,
	signal,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { entityId } from "../../src/modules/{{Module}}/facts.ts";
import { definition } from "../../src/modules/{{Module}}/flows/{{flow}}.ts";
import { sampleFacts } from "../../src/modules/{{Module}}/samples.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const MODULE = "{{Module}}";
const ENTITY = `${MODULE}-1`;

const STARTER = "ada";

const subject = definition(testDeps());
const NAME = subject.name;
const FLOW_ID = flowOn(NAME, ENTITY);

const SIGNALS: ReadonlyArray<readonly [name: string, payload: unknown]> = [];

const WORKER = fileURLToPath(new URL(`./${NAME}.worker.ts`, import.meta.url));

const WAIT_MS = 3000;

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

async function waitingFor(
	url: string,
	name: string,
	answered: ReadonlySet<number>,
): Promise<number | undefined> {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const rows = await client.query(
			"SELECT seq, kind, payload FROM facts WHERE entity_id = $1 AND kind IN ('wait_started', 'wait_ended') ORDER BY seq",
			[FLOW_ID],
		);
		let open: { seq: number; payload: Record<string, unknown> } | undefined;
		for (const row of rows.rows) {
			if (row.kind === "wait_started") {
				open = { seq: Number(row.seq), payload: row.payload };
			} else if (open?.payload.name === row.payload.name) {
				open = undefined;
			}
		}
		if (open === undefined || answered.has(open.seq)) return undefined;
		const or = Array.isArray(open.payload.or) ? open.payload.or : [];
		return [open.payload.name, ...or].includes(name) ? open.seq : undefined;
	} finally {
		await client.end();
	}
}

const onStore = (
	url: string,
	use: (store: PostgresStore) => Effect.Effect<unknown, unknown>,
) => Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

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
		await onStore(url, (store) =>
			signal(store, subject, FLOW_ID, name, payload).pipe(
				provideCaller({
					source: "trpc",
					address: TEST_ADDRESS,
					user: { id: STARTER },
				}),
			),
		);
	}
}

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
						`the second worker did not stop within ${ms} ms: ${NAME} still waits; next: list each signal a person sends it in SIGNALS`,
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
			WAIT_MS: String(WAIT_MS),
		},
		stdio: "inherit",
	});
	const exit = new Promise<number | null>((resolve) =>
		child.on("exit", (code) => resolve(code)),
	);
	return { child, exit };
}

describe(`${NAME} across a kill`, () => {
	test(
		"killed during the wait and resumed: one fact, one flow_completed",
		async () => {
			await withTestDatabase(async (url) => {
				const workers: ReturnType<typeof worker>[] = [];
				try {
					const first = worker(url, "w1", "start");
					workers.push(first);
					const end = Date.now() + SIGN_MS;
					while (!(await kinds(url, FLOW_ID)).includes("step_completed")) {
						if (Date.now() > end) throw new Error("the step never completed");
						await sleep(100);
					}
					first.child.kill("SIGKILL");
					await first.exit;
					expect(await kinds(url, FLOW_ID)).not.toContain("flow_completed");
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
					expect(await kinds(url, entityId(ENTITY))).toEqual(
						sampleFacts(ENTITY).map((fact) => fact.type),
					);
					const journal = await kinds(url, FLOW_ID);
					expect(journal.filter((k) => k === "step_completed")).toHaveLength(1);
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
});
