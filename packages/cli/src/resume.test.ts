import { fileURLToPath } from "node:url";
import {
	flow,
	HOLD_ACT_TRIES,
	inboxOf,
	memoryStore,
	type NewFact,
	runFlow,
	type Store,
	StoreError,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { agentTypeResumeAnswer, resumeAnswer } from "./resume.js";
import { run } from "./run.js";

const ID = "Order.ship:1";
const URL = "postgres://alice:secret@127.0.0.1:1/x";
const RETRIES = { "Order.ship": "role:admin" };
const RULES = { retries: RETRIES, standing: ["Order.ship"] };
const USAGE =
	"psytogen resume <flow id>|<Module>.<agent type> [--by user:<id>] [--database <url>] [--format text|json]";

const STARTED: NewFact = {
	type: "flow_started",
	flow: "Order.ship",
	input: {},
	version: "1",
};
const HELD: NewFact = {
	type: "flow_held",
	reason: "failures",
	failures: 5,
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

const inbox = (store: Store) =>
	Effect.runSync(store.load(inboxOf(ID))).map((fact) => fact.payload);

const on = (store: Store) => () => Effect.succeed(store);

describe("resumeAnswer, on the memory store", () => {
	test("a held flow is resumed: its line, exit 0, one retry on its inbox from --by, which the next run takes, recording flow_resumed by them", async () => {
		const store = storeWith(STARTED, HELD);
		expect(
			await resumeAnswer(ID, { by: "user:ops" }, URL, RULES, on(store)),
		).toEqual({
			code: 0,
			stdout: "resumed Order.ship:1: retry at inbox seq 1, from user:ops\n",
			run: {
				resumed: [{ id: ID, segment: ID, seq: 1 }],
				refused: [],
			},
		});
		expect(inbox(store)).toEqual([
			{
				type: "message_received",
				name: "retry",
				payload: {},
				from: "user:ops",
			},
		]);
		const ship = flow("Order.ship", () => Effect.succeed("shipped"), {
			version: "1",
			input: Schema.Struct({}),
			waits: { retry: { answer: "role:admin" } },
		});
		expect(
			await Effect.runPromise(
				runFlow(ship, { store, id: ID, input: {}, worker: "w1" }),
			),
		).toBe("shipped");
		expect(
			Effect.runSync(store.load(ID)).find((f) => f.kind === "flow_resumed")
				?.payload,
		).toMatchObject({ type: "flow_resumed", by: "user:ops", worker: "w1" });
	});

	test("with no --by the retry records no sender", async () => {
		const store = storeWith(STARTED, HELD);
		expect((await resumeAnswer(ID, {}, URL, RULES, on(store))).code).toBe(0);
		expect(inbox(store)).toEqual([
			{ type: "message_received", name: "retry", payload: {} },
		]);
	});

	test("an id with no row, a flow that can still run and one that has ended: one psytogen: resume: line naming why, exit 2, nothing written; no row says no agent type is so named and what to give", async () => {
		const line = (why: string) =>
			`psytogen: resume: ${ID} is not held (${why}): only a held flow is resumed; next: resume it once it is held\n`;
		const ended: NewFact = {
			type: "flow_failed",
			error: "ended: x",
			reason: "x",
		};
		for (const [facts, said] of [
			[
				[],
				`psytogen: resume: ${ID} is not held: no flow is recorded there, and no agent type the project's map reads is named so: only a held flow, or an agent type's held instances, is resumed; next: give a held flow's id, or an agent type's name, <Module>.<agent type>\n`,
			],
			[[STARTED], line("open")],
			[[STARTED, HELD, ended], line("ended")],
		] as const) {
			const store = storeWith(...facts);
			expect(await resumeAnswer(ID, {}, URL, RULES, on(store))).toEqual({
				code: 2,
				stderr: said,
			});
			expect(inbox(store)).toEqual([]);
		}
	});

	test("a standing flow's own instance that failed or was ended names the command that begins it again; one that completed, one of a flow no longer standing and any other instance do not", async () => {
		const own = "Order.ship:standing";
		const failed: NewFact = { type: "flow_failed", error: "x" };
		const ended: NewFact = { ...failed, error: "ended: x", reason: "x" };
		const completed: NewFact = { type: "flow_completed", result: null };
		const held = "resume it once it is held";
		const again = `begin this standing flow again, psytogen migrate ${own} --apply --by user:<id>`;
		for (const [id, end, how, standing, next] of [
			[own, ended, "ended", ["Order.ship"], again],
			[own, failed, "failed", ["Order.ship"], again],
			[own, completed, "completed", ["Order.ship"], held],
			[own, ended, "ended", [], held],
			["Order.ship:2", ended, "ended", ["Order.ship"], held],
		] as const) {
			const store = memoryStore();
			Effect.runSync(store.append([{ entityId: id, facts: [STARTED, end] }]));
			expect(
				await resumeAnswer(
					id,
					{},
					URL,
					{ retries: RETRIES, standing },
					on(store),
				),
			).toEqual({
				code: 2,
				stderr: `psytogen: resume: ${id} is not held (${how}): only a held flow is resumed; next: ${next}\n`,
			});
			expect(Effect.runSync(store.load(inboxOf(id)))).toEqual([]);
		}
	});

	test("an inbox a message moves between the read and the write is read again, HOLD_ACT_TRIES tries in all: moved at every try, one line saying to resume it again, nothing written; one try fewer and it lands above the messages", async () => {
		const busy = (store: Store, moves: number): Store => {
			let left = moves;
			return {
				...store,
				append: (writes, options) =>
					Effect.flatMap(
						Effect.suspend(() =>
							left-- > 0
								? store.append([
										{
											entityId: inboxOf(ID),
											facts: [{ type: "message_received", name: "note" }],
										},
									])
								: Effect.void,
						),
						() => store.append(writes, options),
					),
			};
		};
		const moved = storeWith(STARTED, HELD);
		const landed = storeWith(STARTED, HELD);
		expect([
			await resumeAnswer(ID, {}, URL, RULES, on(busy(moved, HOLD_ACT_TRIES))),
			await resumeAnswer(
				ID,
				{},
				URL,
				RULES,
				on(busy(landed, HOLD_ACT_TRIES - 1)),
			),
		]).toEqual([
			{
				code: 2,
				stderr: `psytogen: resume: ${ID}'s inbox moved while it was read, at each of ${HOLD_ACT_TRIES} tries; next: resume it again\n`,
			},
			{
				code: 0,
				stdout: `resumed ${ID}: retry at inbox seq ${HOLD_ACT_TRIES}\n`,
				run: {
					resumed: [{ id: ID, segment: ID, seq: HOLD_ACT_TRIES }],
					refused: [],
				},
			},
		]);
		expect(inbox(moved).map((message) => message.name)).not.toContain("retry");
	});

	test("a flow whose code lists no retry is refused by the engine's own wait check, nothing written", async () => {
		const store = storeWith(STARTED, HELD);
		expect(
			await resumeAnswer(ID, {}, URL, { ...RULES, retries: {} }, on(store)),
		).toEqual({
			code: 2,
			stderr: `psytogen: resume: Order.ship's code lists no retry among its waits, as the map reads it, so nothing resumes ${ID}; next: list retry in its waits, or end it\n`,
		});
		expect(inbox(store)).toEqual([]);
	});

	test("a store that cannot be opened is one line with no URL, user or password, for one id and for an agent type's held instances, nothing on stdout", async () => {
		const failing = () =>
			Effect.fail(
				new StoreError({
					cause: new Error(
						`password authentication failed for user "alice" at ${URL} (secret)`,
					),
				}),
			);
		const one = await resumeAnswer(ID, {}, URL, RULES, failing);
		const agentType = await agentTypeResumeAnswer(
			"Order.triage",
			{ by: "user:ops" },
			URL,
			RETRIES,
			failing,
		);
		expect([one.code, agentType.code, agentType.stdout]).toEqual([2, 2, ""]);
		for (const said of ["stderr" in one ? one.stderr : "", agentType.stderr]) {
			expect(said.split("\n").filter(Boolean)).toHaveLength(1);
			expect(said).toMatch(/^psytogen: resume: cannot read the journal: /);
			for (const secret of ["alice", "secret", "127.0.0.1:1"]) {
				expect(said).not.toContain(secret);
			}
		}
	});
});

describe("psytogen resume's command line", () => {
	const io = () => {
		const out = { stdout: "", stderr: "" };
		return {
			out,
			io: {
				cwd: process.cwd(),
				env: {},
				stdout: { write: (t: string) => (out.stdout += t) },
				stderr: { write: (t: string) => (out.stderr += t) },
			},
		};
	};
	test("no id, two ids and a --by that is no person are refused in one line, exit 2", async () => {
		for (const [argv, said] of [
			[["resume"], `psytogen: resume needs a flow id: ${USAGE}\n`],
			[
				["resume", "a", "b"],
				`psytogen: resume takes one flow id, got 2 ("a", "b"); quote an id that holds a space: ${USAGE}\n`,
			],
			[
				["resume", ID, "--by", "agent:a1"],
				`psytogen: resume's --by must be a person's party id, user:<id>: ${USAGE}\n`,
			],
		] as const) {
			const { out, io: given } = io();
			expect(await run([...argv], given as never)).toBe(2);
			expect(out).toEqual({ stdout: "", stderr: said });
		}
	});

	test("its help names both forms and says it runs the project's psytogen.ts; a working directory with no psytogen.ts is refused before the database is opened", async () => {
		const help = io();
		expect(await run(["resume", "--help"], help.io as never)).toBe(0);
		expect(help.out.stdout).toContain("<flow id>|<Module>.<agent type>");
		expect(help.out.stdout).toContain("runs the project's psytogen.ts");
		const bare = io();
		const cwd = fileURLToPath(
			new globalThis.URL("../reference/", import.meta.url),
		);
		expect(
			await run(["resume", "Order.triage", "--database", URL], {
				...bare.io,
				cwd,
			} as never),
		).toBe(2);
		expect(bare.out.stdout).toBe("");
		expect(bare.out.stderr).toMatch(/^psytogen: resume: no psytogen\.ts at /);
		expect(bare.out.stderr).not.toContain("journal");
	});

	test("--database given no value says to leave it off, for every command that takes it", async () => {
		for (const argv of [
			["resume", ID, "--database"],
			["view", "--database"],
			["end", ID, "--reason", "r", "--database", "--by", "user:a"],
			["trace", ID, "--database"],
		]) {
			const { out, io: given } = io();
			expect(await run(argv, given as never), argv.join(" ")).toBe(2);
			expect(out.stderr).toBe(
				"psytogen: --database needs a URL; leave it off to use DATABASE_URL in the shell or in the project root's .env\n",
			);
		}
	});
});
