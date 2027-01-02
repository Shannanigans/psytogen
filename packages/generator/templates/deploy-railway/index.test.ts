import {
	chmodSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { deployPort } from "../../../ports/deploy.ts";
import { railway } from "./index.ts";

let bin: string;

beforeEach(() => {
	bin = mkdtempSync(join(tmpdir(), "railway-"));
	vi.stubEnv("PATH", `${bin}:/usr/bin:/bin`);
	onATerminal(true);
});
afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(bin, { recursive: true });
});

function onATerminal(isTTY: boolean) {
	for (const stream of [process.stdin, process.stdout]) {
		Object.defineProperty(stream, "isTTY", {
			value: isTTY,
			configurable: true,
		});
	}
}

function standIn(
	answers: Readonly<Record<string, string>>,
	exit = 0,
	fails = "",
) {
	const cases = Object.entries(answers).map(
		([line, text]) => `"${line}") echo '${text}' ;;`,
	);
	if (fails !== "") cases.push(`"${fails}") exit 1 ;;`);
	writeFileSync(
		join(bin, "railway"),
		`#!/bin/sh\necho "$*" >> "${bin}/lines"\ncase "$*" in\n${cases.join("\n")}\nesac\nexit ${exit}\n`,
	);
	chmodSync(join(bin, "railway"), 0o755);
}
const lines = () =>
	readFileSync(join(bin, "lines"), "utf8").trimEnd().split("\n");
const { prepare, held, live, logs, shell } = railway.make();

test("the adapter holds its port's contract", async () => {
	await Effect.runPromise(deployPort.contract(railway.make()));
});

test("prepare gives the server a domain once", async () => {
	const list = "domain list --service server --json";
	standIn({ [list]: '{"domains":[]}' });
	await Effect.runPromise(prepare());
	standIn({ [list]: '{"domains":[{"domain":"a.up.railway.app"}]}' });
	await Effect.runPromise(prepare());
	expect(lines()).toEqual([
		"config apply",
		list,
		"domain --service server",
		"config apply",
		list,
	]);
});

test("prepare says to run it again where the domain is refused", async () => {
	const list = "domain list --service server --json";
	standIn({ [list]: '{"domains":[]}' }, 0, "domain --service server");
	expect(await Effect.runPromise(Effect.flip(prepare()))).toMatchObject({
		reason: "railway domain --service server ended with 1",
		next: expect.stringContaining("run pnpm command deploy.prepare again"),
	});
});

test("prepare with no terminal to answer on is refused before Railway is run, naming what to run instead", async () => {
	onATerminal(false);
	standIn({});
	expect(await Effect.runPromise(Effect.flip(prepare()))).toMatchObject({
		reason: expect.stringContaining("there is no terminal to answer on"),
		next: expect.stringMatching(
			/railway config plan .*railway config apply --yes .*railway domain --service server$/,
		),
	});
	expect(existsSync(join(bin, "lines"))).toBe(false);
});

test("an answer in another form is refused, and nothing is done on a guess", async () => {
	for (const answer of ["", "[]", '{"hosts":[]}']) {
		standIn({
			"domain list --service server --json": answer,
			"variable list --service server --json": answer.replace("{", "[{"),
		});
		for (const asked of [prepare(), held()]) {
			expect(await Effect.runPromise(Effect.flip(asked))).toMatchObject({
				reason: expect.stringContaining("in a form this adapter does not read"),
			});
		}
	}
	expect(lines()).not.toContain("domain --service server");
});

test("held answers each name, a sealed one too, and no value", async () => {
	standIn({
		"variable list --service server --json": '{"A":"secret","SEALED":null}',
	});
	expect(await Effect.runPromise(held())).toEqual(["A", "SEALED"]);
});

test("live, logs and shell are one line each; a line that fails is refused, but a shell's", async () => {
	standIn({}, 3);
	expect(await Effect.runPromise(Effect.flip(live()))).toMatchObject({
		reason: "railway up --service server --ci ended with 3",
		next: "mend what it printed, or what pnpm command deploy.logs prints, then try again",
	});
	await Effect.runPromise(Effect.flip(logs()));
	await Effect.runPromise(shell());
	expect(lines()).toEqual([
		"up --service server --ci",
		"logs --service server --deployment --latest --lines 500",
		"ssh --service server sh /app/deploy/shell.sh",
	]);
	rmSync(join(bin, "railway"));
	expect(await Effect.runPromise(Effect.flip(shell()))).toMatchObject({
		reason: "railway was not started (ENOENT)",
	});
});
