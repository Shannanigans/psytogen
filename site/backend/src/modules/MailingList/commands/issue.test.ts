import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { told } from "../told.ts";
import { command } from "./issue.ts";

let directory = "";
let file = "";
let blank = "";

beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "issue-"));
	file = join(directory, "issue.txt");
	blank = join(directory, "blank.txt");
	writeFileSync(file, "Words of the issue.\n");
	writeFileSync(blank, " \n");
});

afterAll(() => rmSync(directory, { recursive: true }));

async function ran(args: string[]) {
	let out = "";
	let err = "";
	const code = await command.run({
		args,
		stdout: { write: (text: string) => (out += text) },
		stderr: { write: (text: string) => (err += text) },
	});
	return { code, out, err };
}

test("a line it does not take is refused with exit 2 and its usage, before any store is asked, and repeats no address", async () => {
	const subject = ["--issue", "1.2.3", "--subject", "An issue"];
	for (const args of [
		[],
		subject,
		["--subject", "An issue", "--text", file],
		["--issue", "An issue", "--subject", "An issue", "--text", file],
		[...subject, "--text", blank],
		[...subject, "--text", join(directory, "none.txt")],
		["--issue", "1.2.3", "--subject", "Two\nlines", "--text", file],
		[...subject, "--text", file, "--preview", "ada@example"],
		[...subject, "--text", file, "--preview", "ada@example.com", "--send"],
		[...subject, "--text", file, "--sent"],
	]) {
		const { code, out, err } = await ran(args);
		expect(code).toBe(2);
		expect(out).toBe("");
		expect(err).toContain("--send ");
		expect(err).not.toContain("ada@");
	}
});

const state = {
	stage: "done",
	trouble: null,
	held: false,
	sent: 2,
	refused: 0,
	unknown: 0,
	unsent: 0,
} as const;

test.each([
	["every address was sent to", state, 0],
	["one was refused", { ...state, refused: 1 }, 1],
	["one may not have arrived", { ...state, unknown: 1 }, 1],
	["some are left after it gave up", { ...state, unsent: 1 }, 1],
	["it stopped", { ...state, stage: "stopped", trouble: "held" }, 1],
	["the engine holds it", { ...state, stage: "sending", held: true }, 1],
	["it rests", { ...state, stage: "resting", trouble: "held" }, 75],
	["it moves", { ...state, stage: "sending" }, undefined],
] as const)("the exit code where %s", (_says, now, code) => {
	expect(told(now, false)?.code).toBe(code);
});
