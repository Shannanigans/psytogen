import type { CommandIo } from "@psytogen/flow";
import { expect, test } from "vitest";
import type { Command } from "../../providers/command/command.ts";
import { runCommand, runsACommand, started, type UserOf } from "./commands.ts";

function recording(seen: string[], users: CommandIo["user"][] = []): Command {
	return {
		name: "demo.echo",
		run: (io) => {
			seen.push(...io.args);
			users.push(io.user);
			return 3;
		},
	};
}

function stream() {
	const written = { text: "" };
	return { written, write: (text: string) => (written.text += text) };
}

function usersOf(asked: string[]): UserOf {
	const held: Record<string, CommandIo["user"]> = {
		"u-1": { id: "u-1", role: "admin" },
		"u-2": { id: "u-2", role: null },
	};
	return async (id) => {
		asked.push(id);
		return held[id];
	};
}

test("the named command runs with the rest of the line, answering its code", async () => {
	const seen: string[] = [];
	const out = stream();
	const code = await runCommand(
		["demo.echo", "a", "--b"],
		{ stdout: out, stderr: out },
		[recording(seen)],
	);
	expect(code).toBe(3);
	expect(seen).toEqual(["a", "--b"]);
	expect(out.written.text).toBe("");
});

test("an unknown name, and none, each write their line to stderr and answer 2", async () => {
	const out = stream();
	const err = stream();
	const io = { stdout: out, stderr: err };
	expect(runsACommand(["demo.nope"], [recording([])])).toBe(false);
	expect(runsACommand(["demo.echo"], [recording([])])).toBe(true);
	expect(await runCommand(["demo.nope"], io, [recording([])])).toBe(2);
	expect(await runCommand([], io, [])).toBe(2);
	expect(out.written.text).toBe("");
	expect(err.written.text).toBe(
		[
			'command: no command "demo.nope"; the commands are demo.echo',
			"command: no command named; the commands are none",
			"",
		].join("\n"),
	);
});

test.each(["--help", "-h"])(
	"%s writes the usage and the commands to stdout and answers 0",
	async (asked) => {
		const out = stream();
		const err = stream();
		const io = { stdout: out, stderr: err };
		expect(runsACommand([asked], [recording([])])).toBe(false);
		expect(await runCommand([asked], io, [recording([])])).toBe(0);
		expect(out.written.text).toBe(
			"pnpm command <key>.<name> [args]; the commands are demo.echo\n",
		);
		expect(err.written.text).toBe("");
	},
);

test("--as <id>, wherever it stands, is taken out of the line and the command handed the user userOf reads, with their role", async () => {
	const seen: string[] = [];
	const users: CommandIo["user"][] = [];
	const asked: string[] = [];
	const out = stream();
	const io = { stdout: out, stderr: out };
	const lines = [
		["demo.echo", "a", "--as", "u-1", "--b"],
		["--as=u-2", "demo.echo", "a", "--b"],
	];
	for (const line of lines) {
		const code = await runCommand(
			line,
			io,
			[recording(seen, users)],
			usersOf(asked),
		);
		expect(code).toBe(3);
	}
	expect(seen).toEqual(["a", "--b", "a", "--b"]);
	expect(users).toEqual([
		{ id: "u-1", role: "admin" },
		{ id: "u-2", role: null },
	]);
	expect(asked).toEqual(["u-1", "u-2"]);
	expect(out.written.text).toBe("");
});

test("with no --as the command acts as nobody, whatever its arguments hold, and no user is read", async () => {
	const users: CommandIo["user"][] = [];
	const asked: string[] = [];
	const out = stream();
	const code = await runCommand(
		["demo.echo", '{"user":"u-1"}', "as", "u-1"],
		{ stdout: out, stderr: out },
		[recording([], users)],
		usersOf(asked),
	);
	expect(code).toBe(3);
	expect(users).toEqual([undefined]);
	expect(asked).toEqual([]);
});

test("an id no user holds, --as with no id or given twice, and a name no module lists each write one line and answer 2, the command not run", async () => {
	const users: CommandIo["user"][] = [];
	const asked: string[] = [];
	const err = stream();
	const io = { stdout: stream(), stderr: err };
	for (const line of [
		["demo.echo", "--as", "u-9"],
		["demo.echo", "--as"],
		["demo.echo", "--as="],
		["demo.echo", "--as", "u-1", "--as", "u-2"],
		["demo.nope", "--as", "u-1"],
	]) {
		const code = await runCommand(
			line,
			io,
			[recording([], users)],
			usersOf(asked),
		);
		expect([line, code]).toEqual([line, 2]);
	}
	expect(users).toEqual([]);
	expect(asked).toEqual(["u-9"]);
	expect(err.written.text).toBe(
		[
			"command: --as u-9 names no user, so nothing ran; give the id of a user who has signed up",
			"command: --as takes the id of the user the command acts as: pnpm command <key>.<name> --as <user id> [args]",
			"command: --as takes the id of the user the command acts as: pnpm command <key>.<name> --as <user id> [args]",
			"command: --as is given twice; name one user",
			'command: no command "demo.nope"; the commands are demo.echo',
			"",
		].join("\n"),
	);
});

test("with no userOf, a project with no users, --as is refused with exit 2 and the command not run", async () => {
	const users: CommandIo["user"][] = [];
	const err = stream();
	expect(
		runsACommand(["demo.echo", "--as", "u-1"], [recording([])], false),
	).toBe(false);
	const code = await runCommand(
		["demo.echo", "--as", "u-1"],
		{ stdout: stream(), stderr: err },
		[recording([], users)],
	);
	expect(code).toBe(2);
	expect(users).toEqual([]);
	expect(err.written.text).toBe(
		"command: --as names a user, and this project has none: run the command without --as\n",
	);
});

test("a command that throws, and a user's read that throws, each answer 1 with one line naming the failure and its cause", async () => {
	const failure = new Error("Failed to connect", {
		cause: new Error("connect ECONNREFUSED 127.0.0.1:1"),
	});
	const err = stream();
	const io = { stdout: stream(), stderr: err };
	const boom: Command = {
		name: "demo.boom",
		run: () => {
			throw failure;
		},
	};
	expect(await runCommand(["demo.boom"], io, [boom])).toBe(1);
	expect(
		await runCommand(["demo.boom", "--as", "u-1"], io, [boom], async () => {
			throw failure;
		}),
	).toBe(1);
	expect(err.written.text).toBe(
		[
			"command: demo.boom: Failed to connect: connect ECONNREFUSED 127.0.0.1:1",
			"command: --as u-1: Failed to connect: connect ECONNREFUSED 127.0.0.1:1",
			"",
		].join("\n"),
	);
});

test("a start that throws before its command runs answers 1 with one line, and one that does not its command's code", async () => {
	const err = stream();
	expect(
		await started(err, async () => {
			throw new Error("TOKEN_SECRET is too short\nset a longer one");
		}),
	).toBe(1);
	expect(await started(err, async () => 3)).toBe(3);
	expect(err.written.text).toBe("command: TOKEN_SECRET is too short\n");
});
