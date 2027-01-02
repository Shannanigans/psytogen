import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	endFlow,
	memoryStore,
	type NewFact,
	type Store,
	StoreError,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterAll, describe, expect, test } from "vitest";
import { COMMANDS } from "./commands/index.js";
import { type EndInstance, endAnswer } from "./end.js";
import { resumeAnswer } from "./resume.js";
import { run } from "./run.js";

const ID = "Order.ship:1";
const URL = "postgres://u:secret@127.0.0.1:1/x";
const USAGE =
	"psytogen end <flow id> --reason <text> [--by <party id>] [--database <url>]";
const BY = { by: "user:ops", reason: "wrong order" };

const STARTED: NewFact = {
	type: "flow_started",
	flow: "Order.ship",
	input: {},
	version: "1",
};
const HELD: NewFact = {
	type: "flow_held",
	reason: "definition",
	failures: 1,
	error: "x",
	inbox: 0,
	worker: "w0",
};

const storeWith = (...facts: NewFact[]): Store => {
	const store = memoryStore();
	if (facts.length > 0) {
		Effect.runSync(store.append([{ entityId: ID, facts }]));
	}
	return store;
};

const journal = (store: Store) =>
	Effect.runSync(store.load(ID)).map((fact) => ({
		seq: fact.seq,
		...fact.payload,
	}));

const on =
	(store: Store): EndInstance =>
	(_url, id, options) =>
		endFlow(store, id, options);

describe("endAnswer, on the memory store", () => {
	test("a held flow is ended: its line names the id, the end's seq and the reason, exit 0, and the journal's last fact is the end, recording who and why", async () => {
		const store = storeWith(STARTED, HELD);
		expect(await endAnswer(ID, BY, URL, on(store))).toEqual({
			code: 0,
			stdout: "ended Order.ship:1 at seq 3: wrong order\n",
		});
		expect(journal(store).at(-1)).toEqual({
			seq: 3,
			type: "flow_failed",
			error: "ended by user:ops: wrong order",
			by: "user:ops",
			reason: "wrong order",
		});
	});

	test("a flow waiting for a signal is ended as a held one is", async () => {
		const store = storeWith(STARTED, {
			type: "wait_started",
			name: "go",
			kind: "signal",
		});
		expect(await endAnswer(ID, BY, URL, on(store))).toEqual({
			code: 0,
			stdout: "ended Order.ship:1 at seq 3: wrong order\n",
		});
	});

	test("a flow never started and one that is over: one psytogen: end: line saying which, exit 2, the journal unchanged", async () => {
		for (const [facts, why] of [
			[[], "no flow is recorded there; next: give a flow instance's id"],
			[
				[STARTED, { type: "flow_completed", result: null, worker: "w0" }],
				"it is over already (completed); next: end one that is not",
			],
			[
				[STARTED, HELD, { type: "flow_failed", error: "boom", worker: "w0" }],
				"it is over already (failed); next: end one that is not",
			],
			[
				[STARTED, { type: "flow_closed", to: `${ID}#2`, worker: "w0" }],
				"it is over already (closed); next: end one that is not",
			],
		] as const) {
			const store = storeWith(...facts);
			const before = journal(store);
			expect(await endAnswer(ID, BY, URL, on(store)), why).toEqual({
				code: 2,
				stderr: `psytogen: end: ${ID} is not ended: ${why}\n`,
			});
			expect(journal(store)).toEqual(before);
		}
	});

	test("a delivery ended by its party's id: the line names the segment it goes on as; the same command again is refused, exit 2, naming who ended it, when, and that segment, whose own id ends it; a resume by the party's id still reaches the thread's current one", async () => {
		const party = "outside:Mail.send/ada";
		const store = memoryStore();
		await Effect.runPromise(
			store.append([
				{ entityId: party, facts: [{ ...STARTED, flow: "Mail.send" }] },
			]),
		);
		expect(await endAnswer(party, BY, URL, on(store))).toEqual({
			code: 0,
			stdout: `ended ${party} at seq 2, its thread going on as ${party}#2: wrong order\n`,
		});
		const [, ended] = Effect.runSync(store.load(party));
		expect(await endAnswer(party, BY, URL, on(store))).toEqual({
			code: 2,
			stderr: `psytogen: end: ${party} is not ended: it was ended already, by user:ops at ${ended?.recordedAt.toISOString()}, and its thread goes on as ${party}#2; next: give that id to end that one\n`,
		});
		expect(await endAnswer(`${party}#2`, BY, URL, on(store))).toEqual({
			code: 0,
			stdout: `ended ${party}#2 at seq 2, its thread going on as ${party}#3: wrong order\n`,
		});
		await Effect.runPromise(
			store.append([{ entityId: `${party}#3`, facts: [HELD] }]),
		);
		expect(
			await resumeAnswer(
				party,
				{},
				URL,
				{ retries: { "Mail.send": "role:admin" }, standing: [] },
				() => Effect.succeed(store),
			),
		).toMatchObject({
			code: 0,
			stdout: expect.stringContaining(`${party}#3`),
		});
	});

	test("a held flow whose journal moved between the end's read and its append: one line saying so, exit 2, the end not written", async () => {
		const held = storeWith(STARTED, HELD);
		const moving: Store = {
			...held,
			rows: (ids) =>
				Effect.tap(held.rows(ids), () =>
					Effect.orDie(
						held.append([
							{ entityId: ID, facts: [{ type: "flow_resumed", worker: "w0" }] },
						]),
					),
				),
		};
		expect(await endAnswer(ID, BY, URL, on(moving))).toEqual({
			code: 2,
			stderr: `psytogen: end: ${ID} moved while it was read; read it again\n`,
		});
		expect(journal(held).map((fact) => fact.type)).toEqual([
			"flow_started",
			"flow_held",
			"flow_resumed",
		]);
	});

	test("a store that fails: one line, cannot read the journal and its first line, exit 2, the URL and its password never printed", async () => {
		const held = storeWith(STARTED, HELD);
		const failing: Store = {
			...held,
			rows: () =>
				Effect.fail(
					new StoreError({
						cause: new Error(`connect ECONNREFUSED ${URL}\nsecond line`),
					}),
				),
		};
		const answer = await endAnswer(ID, BY, URL, on(failing));
		expect(answer).toEqual({
			code: 2,
			stderr:
				"psytogen: end: cannot read the journal: connect ECONNREFUSED <DATABASE_URL>\n",
		});
		expect(JSON.stringify(answer)).not.toContain("secret");
		expect(journal(held).map((fact) => fact.type)).toEqual([
			"flow_started",
			"flow_held",
		]);
	});

	test.each([
		[
			"postgres://u:pw%zzsecret@localhost:5432/shop",
			'password "pw%zzsecret" refused (postgres://u:pw%zzsecret@localhost:5432/shop)',
			'password "***" refused (<DATABASE_URL>)',
		],
		[
			"postgres://u:pw%40secret@localhost:5432/shop",
			'password "pw%40secret" refused, read as "pw@secret" (postgres://u:pw%40secret@localhost:5432/shop)',
			'password "***" refused, read as "***" (<DATABASE_URL>)',
		],
	])(
		"a failure naming the password of %s: hidden as written, and as decoded where its escape is well formed",
		async (url, failure, shown) => {
			const failing: Store = {
				...storeWith(STARTED, HELD),
				rows: () => Effect.fail(new StoreError({ cause: new Error(failure) })),
			};
			const answer = await endAnswer(ID, BY, url, on(failing));
			expect(answer).toEqual({
				code: 2,
				stderr: `psytogen: end: cannot read the journal: ${shown}\n`,
			});
			expect(JSON.stringify(answer)).not.toContain("secret");
		},
	);
});

describe("psytogen end, through the command line", () => {
	const made: string[] = [];
	afterAll(() => {
		for (const dir of made) rmSync(dir, { recursive: true, force: true });
	});

	const root = (): string => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-end-"));
		made.push(dir);
		mkdirSync(join(dir, "backend"));
		writeFileSync(
			join(dir, "backend", "psytogen.ts"),
			'export const service = { name: "end", path: "backend" };\n',
		);
		return dir;
	};

	async function ended(...argv: string[]) {
		let stdout = "";
		let stderr = "";
		const code = await run(["end", ...argv], {
			stdout: { write: (text: string) => (stdout += text) },
			stderr: { write: (text: string) => (stderr += text) },
			cwd: root(),
			env: {},
		});
		return { code, stdout, stderr };
	}

	test("a usage error, exit 2, one line quoting the usage: no id, two ids, no --reason, an empty one, a --by that is no party id", async () => {
		for (const [argv, line] of [
			[[], `end needs a flow id: ${USAGE}`],
			[["--reason", "x"], `end needs a flow id: ${USAGE}`],
			[
				[ID, "Order.ship:2", "--reason", "x"],
				`end takes one flow id, got 2 ("${ID}", "Order.ship:2"); quote an id that holds a space: ${USAGE}`,
			],
			[[ID], `end needs --reason <text>: ${USAGE}`],
			[[ID, "--database", URL], `end needs --reason <text>: ${USAGE}`],
			[[ID, "--reason", ""], `end needs --reason <text>: ${USAGE}`],
			[
				[ID, "--reason", "x", "--by", ""],
				`end's --by must be a party id, <kind>:<name> such as user:<id>: ${USAGE}`,
			],
			[
				[ID, "--reason", "x", "--format", "json"],
				"--format does not apply to end; it applies to check, map, diff, drift, trace, versions, resume, migrate, refold, reprice and plan",
			],
		] as const) {
			expect(await ended(...argv)).toEqual({
				code: 2,
				stdout: "",
				stderr: `psytogen: ${line}\n`,
			});
		}
	});

	test("the parse: --by as given, a party id, undefined when absent, so the end records nobody; one that is no party id a usage error", () => {
		const end = COMMANDS.find((entry) => entry.name === "end");
		if (end === undefined) throw new Error("no record end");
		const values = { reason: "wrong order" } as Parameters<typeof end.parse>[0];
		expect(end.parse(values, [ID], ".")).toEqual({
			help: false,
			command: "end",
			flowId: ID,
			reason: "wrong order",
			by: undefined,
			database: undefined,
		});
		expect(
			end.parse({ ...values, by: "user:ops", database: URL }, [ID], "."),
		).toEqual({
			help: false,
			command: "end",
			flowId: ID,
			reason: "wrong order",
			by: "user:ops",
			database: URL,
		});
		for (const by of ["ops", "", "user:"]) {
			expect(() => end.parse({ ...values, by }, [ID], ".")).toThrow(
				`end's --by must be a party id, <kind>:<name> such as user:<id>: ${USAGE}`,
			);
		}
	});

	test("no database, neither --database nor DATABASE_URL in the shell nor in the project root's .env: exit 2, the one line naming the three", async () => {
		expect(await ended(ID, "--reason", "wrong order")).toEqual({
			code: 2,
			stdout: "",
			stderr:
				"psytogen: end needs a database: --database <url>, DATABASE_URL in the shell, or DATABASE_URL in the project root's .env\n",
		});
	});

	test("an unreachable database: exit 2, one line, cannot read the journal, the URL and its password never printed", async () => {
		const { code, stdout, stderr } = await ended(
			ID,
			"--reason",
			"wrong order",
			"--database",
			URL,
		);
		expect(code).toBe(2);
		expect(stdout).toBe("");
		expect(stderr.startsWith("psytogen: end: cannot read the journal: ")).toBe(
			true,
		);
		expect(stderr.trimEnd().split("\n")).toHaveLength(1);
		expect(stderr).not.toContain("secret");
		expect(stderr).not.toContain(URL);
	});
});
