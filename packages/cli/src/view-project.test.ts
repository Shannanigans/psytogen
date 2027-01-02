import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMAND_RUNNER } from "@psytogen/generator";
import { afterEach, describe, expect, test } from "vitest";
import type { Ran } from "./child.js";
import {
	AGENTS_READ,
	OUTPUT_MOST,
	type ProjectReads,
	type ProjectRunner,
	pageAsked,
	projectRead,
	projectReads,
	runnerAt,
	USERS_READ,
} from "./view-project.js";

const USERS_COMMAND = USERS_READ.command;

const usersRead = (how: ProjectReads, query: URLSearchParams) =>
	projectRead(how, USERS_READ, query);

const URL_GIVEN = "postgres://reader:not-a-real-secret@db.invalid:5432/shop";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const recording = (ran: Ran) => {
	const calls: { argv: readonly string[]; env: Record<string, string> }[] = [];
	const run: ProjectRunner = async (argv, env) => {
		calls.push({ argv, env: { ...env } });
		return ran;
	};
	return { calls, run };
};

const how = (
	run: ProjectRunner,
	over: Partial<ProjectReads> = {},
): ProjectReads => ({
	run,
	url: URL_GIVEN,
	by: "user:ada",
	commands: () => [USERS_COMMAND, AGENTS_READ.command],
	...over,
});

const query = (text: string) => new URLSearchParams(text);

describe("a project's read, through its own command", () => {
	test("a query it refuses runs nothing: another key, before twice, empty, past the index's 2,676 characters or holding a control character", async () => {
		for (const text of [
			"limit=10",
			"before=a&before=b",
			"before=",
			`before=${"x".repeat(2677)}`,
			"before=a%0Ab",
		]) {
			const { calls, run } = recording({ code: 0, out: "", err: "" });
			expect(typeof (await usersRead(how(run), query(text))), text).toBe(
				"string",
			);
			expect(calls, text).toHaveLength(0);
		}
		expect(pageAsked("users", query(`before=${"x".repeat(2676)}`))).toEqual({
			before: "x".repeat(2676),
		});
	});

	test("it runs auth.users as --by's user alone, 50 a page after the cursor, on the view's database made read-only, one run for a page asked again while it runs, and keeps each row's id, role and join, dropping every other key", async () => {
		const { calls, run } = recording({
			code: 0,
			out: `${JSON.stringify({
				items: [
					{
						id: "bob",
						role: null,
						joined: "2026-01-02T00:00:00.000Z",
						email: "bob@example.com",
						name: "Bob",
					},
				],
				next: "bob",
			})}\n`,
			err: "command: using the database shop on db.invalid:5432\n",
		});
		const read = await usersRead(how(run), query("before=cy"));
		expect(read).toEqual({
			state: "read",
			read: {
				rows: [{ id: "bob", role: null, joined: "2026-01-02T00:00:00.000Z" }],
				next: "bob",
				as: "user:ada",
			},
		});
		expect(JSON.stringify(read)).not.toContain("example.com");
		expect(calls).toHaveLength(1);
		expect(calls[0]?.argv).toEqual([
			USERS_COMMAND,
			"--as",
			"ada",
			JSON.stringify({ before: "cy", limit: 50 }),
		]);
		const url = new URL(calls[0]?.env.DATABASE_URL ?? "");
		expect(url.searchParams.get("options")).toBe(
			"-c default_transaction_read_only=on",
		);
		const pages = recording({ code: 0, out: '{"items":[]}', err: "" });
		const users = projectReads(how(pages.run)).users;
		const twice = await Promise.all([
			users?.([], query("before=cy")),
			users?.([], query("before=cy")),
		]);
		expect(twice[0]).toEqual(twice[1]);
		expect(pages.calls).toHaveLength(1);
		for (const by of [undefined, "outside:mail", "user:"]) {
			const other = recording({ code: 0, out: '{"items":[]}', err: "" });
			await usersRead(how(other.run, { by }), query(""));
			expect(other.calls[0]?.argv, String(by)).toEqual([
				USERS_COMMAND,
				JSON.stringify({ limit: 50 }),
			]);
		}
	});

	test("a refusal is its last line and who it ran as, the database's password never shown; an answer that is no page, a row's id no cursor or its join no instant, no command on the map, no database and a URL it cannot make read-only each a line, nothing run for the last three", async () => {
		const { run } = recording({
			code: 1,
			err: `command: using the database shop on db.invalid:5432\nusers: listing the users is for an admin (${URL_GIVEN}); ask an admin\n`,
			out: "",
		});
		const refused = await usersRead(how(run, { by: "user:bob" }), query(""));
		expect(refused).toEqual({
			state: "failed",
			line: "auth.users as user:bob, exit 1: users: listing the users is for an admin (postgres://reader:***@db.invalid:5432/shop); ask an admin",
		});
		expect(JSON.stringify(refused)).not.toContain("not-a-real-secret");
		for (const item of [
			{ id: 3 },
			{ id: "a\u001b[2Jb", role: null, joined: "2026-01-02T00:00:00.000Z" },
			{ id: "bob", role: null, joined: "yesterday" },
		]) {
			const shapeless = recording({
				code: 0,
				out: JSON.stringify({ items: [item] }),
				err: "",
			});
			expect(await usersRead(how(shapeless.run), query(""))).toEqual({
				state: "failed",
				line: "auth.users answered no page of users",
			});
		}
		for (const over of [
			{ commands: () => [] },
			{ url: undefined },
			{ url: "postgres://reader:x@one:5432,two:5432/shop" },
		]) {
			const none = recording({ code: 0, out: "", err: "" });
			expect(await usersRead(how(none.run, over), query(""))).toMatchObject({
				state: "failed",
			});
			expect(none.calls).toHaveLength(0);
		}
	});

	test("the agents read goes through the same door: agent.list as --by's user, 50 a page after the cursor, read-only, its refusals alike; each row kept to the nine keys the page draws, never a persona or responsibilities; a standing standingOf does not give, a seq below 1, an id whose party id no read takes, or more rows than a page holds, no page", async () => {
		const agent = {
			id: "support",
			standing: "usable",
			model: "fast",
			role: "support",
			tools: ["lookup"],
			delegates: [],
			callers: ["role:support"],
			by: "ada",
			seq: 3,
		};
		const { calls, run } = recording({
			code: 0,
			out: JSON.stringify({
				items: [
					{
						...agent,
						persona: "You are support; the secret word is not-a-real-secret",
						responsibilities: "answer refunds",
					},
				],
				next: "Agent:support",
			}),
			err: "",
		});
		const read = await projectRead(
			how(run),
			AGENTS_READ,
			query("before=Agent:a"),
		);
		expect(read).toEqual({
			state: "read",
			read: { rows: [agent], next: "Agent:support", as: "user:ada" },
		});
		expect(JSON.stringify(read)).not.toContain("not-a-real-secret");
		expect(calls[0]?.argv).toEqual([
			"agent.list",
			"--as",
			"ada",
			JSON.stringify({ before: "Agent:a", limit: 50 }),
		]);
		expect(
			new URL(calls[0]?.env.DATABASE_URL ?? "").searchParams.get("options"),
		).toBe("-c default_transaction_read_only=on");
		const refused = recording({ code: 0, out: "", err: "" });
		expect(
			typeof (await projectRead(
				how(refused.run),
				AGENTS_READ,
				query(`before=${"x".repeat(2677)}`),
			)),
		).toBe("string");
		expect(refused.calls).toHaveLength(0);
		for (const items of [
			[{ ...agent, standing: "asleep" }],
			[{ ...agent, seq: 0 }],
			[{ ...agent, tools: ["a\u0007b"] }],
			Array.from({ length: 51 }, (_, i) => ({ ...agent, id: `a-${i}` })),
			[{ ...agent, id: "a".repeat(2671) }],
		]) {
			const shapeless = recording({
				code: 0,
				out: JSON.stringify({ items }),
				err: "",
			});
			expect(
				await projectRead(how(shapeless.run), AGENTS_READ, query("")),
			).toEqual({
				state: "failed",
				line: "agent.list answered no page of agents",
			});
		}
		const both = recording({ code: 0, out: '{"items":[]}', err: "" });
		const reads = projectReads(how(both.run));
		await Promise.all([
			reads.users?.([], query("")),
			reads.agents?.([], query("")),
		]);
		expect(both.calls.map((call) => call.argv[0]).sort()).toEqual([
			"agent.list",
			"auth.users",
		]);
	});

	test("the runner runs the project's own runner file with the environment given, and stops a child writing past its bound", async () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-view-project-"));
		made.push(root);
		const runner = join(root, ...COMMAND_RUNNER.split("/"));
		mkdirSync(runner, { recursive: true });
		writeFileSync(
			join(runner, "main.ts"),
			[
				"const [name, ...rest] = process.argv.slice(2);",
				"if (name === 'flood') { const line = 'x'.repeat(65536); const more = () => process.stdout.write(line, more); more(); }",
				"process.stdout.write(JSON.stringify({ name, rest, url: process.env.DATABASE_URL }) + '\\n');",
			].join("\n"),
		);
		const run = runnerAt(root);
		const ran = await run(["auth.users", "{}"], {
			DATABASE_URL: "postgres://x",
		});
		expect(ran.code).toBe(0);
		expect(JSON.parse(ran.out)).toEqual({
			name: "auth.users",
			rest: ["{}"],
			url: "postgres://x",
		});
		const flooded = await run(["flood"], {});
		expect(flooded.cut).toBe("size");
		expect(Buffer.byteLength(flooded.out)).toBeLessThanOrEqual(OUTPUT_MOST);
	}, 30_000);
});
