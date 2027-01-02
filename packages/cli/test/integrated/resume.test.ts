import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	inboxOf,
	type NewFact,
	type PostgresStore,
	postgresStore,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { ROWS_PAGE } from "../../src/journal-rows.js";
import { agentTypeResumeAnswer } from "../../src/resume.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const PROJECT = join(REPO, "packages/mapper/fixtures/agents");
const AGENT_TYPE = "Agents.staff";
const OTHER = "Claims.pipeline";
const RETRIES = { [AGENT_TYPE]: "anyone", [OTHER]: "anyone" };

const started = (flow: string): NewFact => ({
	type: "flow_started",
	flow,
	input: {},
	version: "1",
});

const held = (reason: string): NewFact => ({
	type: "flow_held",
	reason,
	failures: 5,
	error: "e",
	inbox: 0,
	worker: "w",
	...(reason === "budget" ? { step: "turn-1-1" } : {}),
});

const REASONS = ["budget", "definition", "failures"];

const withStore = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
): Promise<A> =>
	Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

const seed = (
	url: string,
	plan: ReadonlyArray<readonly [string, string, ReadonlyArray<NewFact>]>,
	inboxes: ReadonlyArray<readonly [string, ReadonlyArray<NewFact>]> = [],
) =>
	withStore(url, (store) =>
		Effect.gen(function* () {
			yield* store.setup;
			for (const [id, flow, facts] of plan) {
				yield* store.append([
					{ entityId: id, facts: [started(flow), ...facts], after: 0 },
				]);
			}
			for (const [id, facts] of inboxes) {
				yield* store.append([{ entityId: inboxOf(id), facts: [...facts] }]);
			}
		}),
	);

const retries = (url: string, ids: readonly string[]) =>
	withStore(url, (store) =>
		Effect.forEach(ids, (id) =>
			Effect.map(store.load(inboxOf(id)), (facts) =>
				facts
					.filter((fact) => fact.payload.name === "retry")
					.map((fact) => fact.payload.from ?? null),
			),
		),
	);

const resume = (...argv: string[]) =>
	spawnSync(process.execPath, [CLI, "resume", ...argv], {
		cwd: PROJECT,
		encoding: "utf8",
		env: { ...process.env, NO_COLOR: "1" },
	});

const heldOfAgentType = (count: number) =>
	Array.from({ length: count }, (_, at) => {
		const id =
			at % 2 === 0
				? `agent:s${String(at).padStart(3, "0")}`
				: `${AGENT_TYPE}:c${String(at).padStart(3, "0")}`;
		return [
			id,
			AGENT_TYPE,
			[held(REASONS[at % REASONS.length] ?? "failures")],
		] as const;
	});

test("the CLI in a project whose map holds the kind: its held instances resumed by --by, each once and each a line, an id holding a line break among them; an instance of another flow, a running and a completed one untouched; a flow that is no kind and a kind not in the project refused, nothing written", async () => {
	await withTestDatabase(async (url) => {
		const forged = `${AGENT_TYPE}:c3\nresumed 9 of ${AGENT_TYPE}'s held instances`;
		await seed(url, [
			["agent:a1", AGENT_TYPE, [held("budget")]],
			[`${AGENT_TYPE}:c1`, AGENT_TYPE, [held("failures")]],
			[forged, AGENT_TYPE, [held("definition")]],
			[
				"agent:a2",
				AGENT_TYPE,
				[{ type: "step_started", step: "turn-1-1", worker: "w" }],
			],
			[
				`${AGENT_TYPE}:c2`,
				AGENT_TYPE,
				[{ type: "flow_completed", result: null, worker: "w" }],
			],
			[`${OTHER}:p1`, OTHER, [held("failures")]],
		]);
		const ids = [
			"agent:a1",
			`${AGENT_TYPE}:c1`,
			forged,
			"agent:a2",
			`${AGENT_TYPE}:c2`,
			`${OTHER}:p1`,
		];
		const ran = resume(AGENT_TYPE, "--by", "user:ops", "--database", url);
		expect({
			status: ran.status,
			stdout: ran.stdout,
			stderr: ran.stderr,
		}).toEqual({
			status: 0,
			stdout: [
				`resumed ${AGENT_TYPE}:c1: retry at inbox seq 1, from user:ops`,
				`resumed ${AGENT_TYPE}:c3\\nresumed 9 of ${AGENT_TYPE}'s held instances: retry at inbox seq 1, from user:ops`,
				"resumed agent:a1: retry at inbox seq 1, from user:ops",
				`resumed 3 of ${AGENT_TYPE}'s held instances, from user:ops`,
				"",
			].join("\n"),
			stderr: "",
		});
		expect(await retries(url, ids)).toEqual([
			["user:ops"],
			["user:ops"],
			["user:ops"],
			[],
			[],
			[],
		]);
		for (const name of [OTHER, "Agents.nope"]) {
			const refused = resume(name, "--by", "user:ops", "--database", url);
			expect({
				status: refused.status,
				stdout: refused.stdout,
				stderr: refused.stderr,
			}).toEqual({
				status: 2,
				stdout: "",
				stderr: `psytogen: resume: ${name} is not held: no flow is recorded there, and no agent type the project's map reads is named so: only a held flow, or an agent type's held instances, is resumed; next: give a held flow's id, or an agent type's name, <Module>.<agent type>\n`,
			});
		}
		expect(await retries(url, ids)).toEqual([
			["user:ops"],
			["user:ops"],
			["user:ops"],
			[],
			[],
			[],
		]);
	});
});

test("more held instances than a page: each resumed once by the cursor, one a retry resumes already its line on stderr, exit 1; run again, nothing is resumed twice and nothing written", async () => {
	await withTestDatabase(async (url) => {
		const plan = heldOfAgentType(ROWS_PAGE + 5);
		await seed(
			url,
			[
				...plan,
				["agent:r1", AGENT_TYPE, [held("definition")]],
				[`${OTHER}:p1`, OTHER, [held("failures")]],
			],
			[
				[
					"agent:r1",
					[{ type: "message_received", name: "retry", payload: {} }],
				],
			],
		);
		const ids = [...plan.map(([id]) => id), "agent:r1", `${OTHER}:p1`];
		const first = await agentTypeResumeAnswer(
			AGENT_TYPE,
			{ by: "user:ops" },
			url,
			RETRIES,
		);
		const lines = first.stdout.split("\n");
		expect(first.code).toBe(1);
		expect(lines.at(-2)).toBe(
			`resumed ${ROWS_PAGE + 5} of ${AGENT_TYPE}'s held instances, from user:ops; 1 not resumed`,
		);
		expect(lines).toHaveLength(ROWS_PAGE + 5 + 2);
		expect(first.stderr).toBe(
			"psytogen: resume: agent:r1 is resumed already, by the retry at its inbox's seq 1: only a held flow is resumed; next: resume it once it is held\n",
		);
		const after = await retries(url, ids);
		expect(after).toEqual([...plan.map(() => ["user:ops"]), [null], []]);
		const again = await agentTypeResumeAnswer(
			AGENT_TYPE,
			{ by: "user:ops" },
			url,
			RETRIES,
		);
		expect(again.code).toBe(1);
		expect(again.stdout).toBe(
			`resumed 0 of ${AGENT_TYPE}'s held instances, from user:ops; ${ROWS_PAGE + 6} not resumed\n`,
		);
		expect(again.stderr.split("\n").filter(Boolean)).toHaveLength(
			ROWS_PAGE + 6,
		);
		expect(await retries(url, ids)).toEqual(after);
	});
});

test("two resumes of the agent type at once: each held instance takes one retry, and the two runs' resumed counts sum to the held", async () => {
	await withTestDatabase(async (url) => {
		const plan = heldOfAgentType(ROWS_PAGE + 5);
		await seed(url, plan);
		const [a, b] = await Promise.all([
			agentTypeResumeAnswer(AGENT_TYPE, { by: "user:a" }, url, RETRIES),
			agentTypeResumeAnswer(AGENT_TYPE, { by: "user:b" }, url, RETRIES),
		]);
		const count = (answer: { stdout: string }) =>
			Number(
				/resumed (\d+) of /.exec(answer.stdout.split("\n").at(-2) ?? "")?.[1],
			);
		expect([a?.code, b?.code].every((code) => code === 0 || code === 1)).toBe(
			true,
		);
		expect(count(a ?? { stdout: "" }) + count(b ?? { stdout: "" })).toBe(
			ROWS_PAGE + 5,
		);
		for (const sent of await retries(
			url,
			plan.map(([id]) => id),
		)) {
			expect(sent).toHaveLength(1);
		}
	});
});

test("none held is said, exit 0; an agent type whose code lists no retry, or answers it flow, holds what no caller's retry resumes: stopped at its first held instance, one line, exit 2, nothing written", async () => {
	await withTestDatabase(async (url) => {
		await seed(url, [
			[
				"agent:a2",
				AGENT_TYPE,
				[{ type: "step_started", step: "turn-1-1", worker: "w" }],
			],
		]);
		expect(await agentTypeResumeAnswer(AGENT_TYPE, {}, url, RETRIES)).toEqual({
			code: 0,
			stdout: `resumed 0 of ${AGENT_TYPE}'s held instances: none is held\n`,
			run: { resumed: [], refused: [] },
			stderr: "",
		});
		await seed(url, [
			["agent:a1", AGENT_TYPE, [held("budget")]],
			["agent:a3", AGENT_TYPE, [held("definition")]],
		]);
		expect(await agentTypeResumeAnswer(AGENT_TYPE, {}, url, {})).toEqual({
			code: 2,
			stdout: "",
			stderr: `psytogen: resume: ${AGENT_TYPE}'s code lists no retry among its waits, as the map reads it, so nothing resumes agent:a1; next: list retry in its waits, or end it\n`,
		});
		expect(
			await agentTypeResumeAnswer(AGENT_TYPE, {}, url, {
				[AGENT_TYPE]: "flow",
			}),
		).toEqual({
			code: 2,
			stdout: "",
			stderr: `psytogen: resume: ${AGENT_TYPE}'s wait "retry" is answered by flow, a step's report; next: leave it to the step that reports; a signal never answers it\n`,
		});
		expect(await retries(url, ["agent:a1", "agent:a3"])).toEqual([[], []]);
	});
});

test("an instance held in a later segment of its thread is resumed by the id it was started at, the line naming the segment; one whose current segment is over is refused naming that one", async () => {
	await withTestDatabase(async (url) => {
		const crossed = (id: string): [string, string, NewFact[]] => [
			id,
			AGENT_TYPE,
			[{ type: "flow_closed", to: `${id}#2`, worker: "w" }],
		];
		await seed(url, [
			crossed("agent:a1"),
			["agent:a1#2", AGENT_TYPE, [held("failures")]],
			crossed("agent:a2"),
			[
				"agent:a2#2",
				AGENT_TYPE,
				[{ type: "flow_completed", result: null, worker: "w" }],
			],
		]);
		const one = resume("agent:a1", "--database", url);
		expect([one.status, one.stdout, one.stderr]).toEqual([
			0,
			"resumed agent:a1#2 (the current segment of agent:a1): retry at inbox seq 1\n",
			"",
		]);
		const over = resume("agent:a2", "--database", url);
		expect([over.status, over.stderr]).toEqual([
			2,
			"psytogen: resume: agent:a2#2 is not held (completed): only a held flow is resumed; next: resume it once it is held\n",
		]);
		expect(await retries(url, ["agent:a1", "agent:a2"])).toEqual([[null], []]);
	});
});
