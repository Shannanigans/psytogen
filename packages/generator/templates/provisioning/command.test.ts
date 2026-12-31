import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import type { Refusal } from "@psytogen/flow";
import { Redacted } from "effect";
import { expect, test } from "vitest";
import { ADMIN, ROLES } from "../../../providers/procedures/roles.ts";
import {
	type Accounts,
	type Provide,
	passwordFrom,
	provision,
} from "./provision.ts";

const EMAIL = "ada@example.com";
const SECRET = "correct-horse-battery";
const ID = "user-1";

const streams = () => {
	let out = "";
	let err = "";
	return {
		stdout: {
			write: (text: string) => {
				out += text;
			},
		},
		stderr: {
			write: (text: string) => {
				err += text;
			},
		},
		read: () => ({ out, err }),
	};
};

const run = async (
	args: readonly string[],
	accounts: () => Accounts,
	password: () => Promise<string | undefined>,
	provide: Provide = async () => {
		throw new Error("reached");
	},
) => {
	const io = streams();
	const code = await provision(
		{ args, stdout: io.stdout, stderr: io.stderr },
		accounts,
		password,
		provide,
	);
	return { code, ...io.read() };
};

const hidden = (out: string, err: string) => {
	expect(out).not.toContain(SECRET);
	expect(err).not.toContain(SECRET);
};

test("a form that is not the command's, an email that is not one, and a role roles.ts does not name, answer 2 and reach nothing", async () => {
	const forms = [
		[],
		["user"],
		["role", EMAIL],
		["nope", EMAIL],
		["user", EMAIL, ADMIN, "extra"],
		["role", EMAIL, ADMIN, ID, "extra"],
	];
	for (const args of forms) {
		let calls = 0;
		const { code } = await run(
			args,
			() => {
				calls += 1;
				throw new Error("reached");
			},
			async () => SECRET,
		);
		expect(code).toBe(2);
		expect(calls).toBe(0);
	}
	for (const args of [
		["user", "not-an-email"],
		["role", "not-an-email", ADMIN],
		["user", '"quoted"@example.com'],
		["user", "user@[127.0.0.1]"],
		["user", "user@example.com."],
		["user", "us..er@example.com"],
		["user", EMAIL, "not a role"],
		["role", EMAIL, "not a role"],
	]) {
		let calls = 0;
		const { code, err } = await run(
			args,
			() => {
				calls += 1;
				throw new Error("reached");
			},
			async () => SECRET,
		);
		expect(code).toBe(2);
		expect(calls).toBe(0);
		if (args.includes("not a role")) expect(err).toContain(ROLES.join(", "));
		hidden("", err);
	}
});

test("a password given as an argument is refused, and the refusal names the command's form and prints no argument back", async () => {
	const usage = (
		await run(
			[],
			() => ({}) as Accounts,
			async () => undefined,
		)
	).err;
	const form = usage.slice(usage.indexOf(":") + 1).trim();
	for (const args of [
		["user", EMAIL, SECRET],
		["role", EMAIL, SECRET],
		["user", SECRET],
		["role", SECRET, ADMIN],
		["user", EMAIL, ADMIN, SECRET],
	]) {
		let calls = 0;
		const { code, out, err } = await run(
			args,
			() => {
				calls += 1;
				throw new Error("reached");
			},
			async () => undefined,
		);
		expect(code).toBe(2);
		expect(calls).toBe(0);
		expect(err).toContain(form);
		hidden(out, err);
	}
});

test("a new email is made through the service, a held email reads no password, a password that is none or empty reaches no service, and the service refusing its length answers 2", async () => {
	let given: Parameters<Provide>[0] | undefined;
	let calls = 0;
	const made = await run(
		["user", EMAIL, ADMIN],
		() => {
			calls += 1;
			return { held: async () => false };
		},
		async () => SECRET,
		async (input) => {
			given = input;
			return { given: true, id: ID, email: input.email, role: input.role };
		},
	);
	expect(made.code).toBe(0);
	expect(calls).toBe(1);
	expect(made.out.split("\n").filter((line) => line !== "")).toEqual([
		expect.stringContaining(EMAIL),
	]);
	expect(made.out).toContain(ID);
	expect({
		...given,
		password:
			given?.password === undefined
				? undefined
				: Redacted.value(given.password),
	}).toEqual({ email: EMAIL, role: ADMIN, password: SECRET });
	hidden(made.out, made.err);

	let passwords = 0;
	const held = await run(
		["user", EMAIL, ADMIN],
		() => ({ held: async () => true }),
		async () => {
			passwords += 1;
			return SECRET;
		},
	);
	expect(held.code).toBe(1);
	expect(passwords).toBe(0);
	expect(held.err).toContain(EMAIL);
	hidden(held.out, held.err);

	for (const typed of [undefined, ""] as const) {
		const refused = await run(
			["user", EMAIL],
			() => ({ held: async () => false }),
			async () => typed,
		);
		expect(refused.code).toBe(2);
		hidden(refused.out, refused.err);
	}
	const short: Refusal = {
		reason: "the password must be 8 to 128 characters",
		next: "give one of 8 to 128 characters",
		kind: "invalid",
	};
	const tooShort = await run(
		["user", EMAIL],
		() => ({ held: async () => false }),
		async () => "x",
		async () => short,
	);
	expect(tooShort.code).toBe(2);
	expect(tooShort.err).toBe(`auth.provision: ${short.reason}\n`);
});

test("giving a role reaches the service with no password and builds no sign-in library, and answers the account and the command that names it, or that the role is given, or the refusal: its reason and next, and for no user how to make one", async () => {
	const noUser: Refusal = {
		reason: `no user holds ${EMAIL}`,
		next: "give the role to an email a user holds",
		kind: "not found",
	};
	const lastAdmin: Refusal = {
		reason: `${EMAIL} holds the last ${ADMIN}`,
		next: "give it to another user first",
		kind: "conflict",
	};
	const other: Refusal = {
		reason: `the account named does not hold ${EMAIL}`,
		next: "run it with the email and no id",
		kind: "not found",
	};
	const account = { email: EMAIL, id: ID, role: null } as const;
	const joined = "2026-01-02T03:04:05.000Z";
	for (const [id, set, code, said] of [
		[
			undefined,
			{ ...account, given: false, joined, signedIn: false, next: "again" },
			0,
			`auth.provision: ${EMAIL} is held by the account ${ID}, joined 2026-01-02, not signed in now, holding no role\nauth.provision: no role is given yet; if that account is the person meant: pnpm command auth.provision role ${EMAIL} ${ADMIN} ${ID}\n`,
		],
		[
			ID,
			{ ...account, given: true, role: ADMIN },
			0,
			`auth.provision: ${EMAIL}, id ${ID}, now holds the role ${ADMIN}\n`,
		],
		[
			undefined,
			noUser,
			1,
			`auth.provision: ${noUser.reason}; make one: pnpm command auth.provision user ${EMAIL} ${ADMIN}\n`,
		],
		[SECRET, other, 1, `auth.provision: ${other.reason}; ${other.next}\n`],
		[
			ID,
			lastAdmin,
			1,
			`auth.provision: ${lastAdmin.reason}; ${lastAdmin.next}\n`,
		],
	] as const) {
		let built = 0;
		const given: Parameters<Provide>[0][] = [];
		const {
			code: answered,
			out,
			err,
		} = await run(
			["role", EMAIL, ADMIN, ...(id === undefined ? [] : [id])],
			() => {
				built += 1;
				throw new Error("reached");
			},
			async () => SECRET,
			async (input) => {
				given.push(input);
				return set;
			},
		);
		expect(answered).toBe(code);
		expect(built).toBe(0);
		expect(given).toEqual([{ email: EMAIL, id, role: ADMIN }]);
		expect(code === 0 ? out : err).toBe(said);
		hidden(out, err);
	}
});

test("a terminal is asked for the password once it no longer shows what is typed, so what is typed at once is the password", async () => {
	const raw: boolean[] = [];
	const terminal = Object.assign(new PassThrough(), {
		isTTY: true,
		setRawMode: (on: boolean) => raw.push(on),
	});
	const typed = await passwordFrom(terminal as unknown as NodeJS.ReadStream, {
		write: (text) => {
			if (!text.startsWith("password")) return;
			expect(raw).toEqual([true]);
			terminal.write(`${SECRET}\rnext\r`);
		},
	});
	expect(typed).toBe(SECRET);
});

test("a throw, from the library or the database, answers 1 with one line naming its cause, and no password", async () => {
	const cause = new Error("duplicate key value violates unique constraint");
	const thrown = new Error("\nInvalid statement:\n\n", { cause });
	for (const [accounts, provide] of [
		[
			() => {
				throw cause;
			},
			undefined,
		],
		[
			() => ({ held: async () => false }),
			async () => {
				throw thrown;
			},
		],
	] as const) {
		const { code, out, err } = await run(
			["user", EMAIL, ADMIN],
			accounts as () => Accounts,
			async () => SECRET,
			provide,
		);
		expect(code).toBe(1);
		expect(out).toBe("");
		expect(err.split("\n").filter((line) => line !== "")).toEqual([
			expect.stringContaining(cause.message),
		]);
		hidden(out, err);
	}
});

test("no file of the back end but a test imports the command, save its module's registry, and none that registry, save the command runner's", () => {
	const source = join(import.meta.dirname, "../../..");
	const only = new Map([
		[
			join(import.meta.dirname, "provision.ts"),
			join(import.meta.dirname, "index.ts"),
		],
		[
			join(import.meta.dirname, "index.ts"),
			join(source, "wiring", "command-runner", "commands.ts"),
		],
	]);
	const reaching: string[] = [];
	for (const file of readdirSync(source, {
		recursive: true,
		encoding: "utf8",
	})) {
		if (!/\.tsx?$/.test(file) || /\.(test|eval)\.tsx?$/.test(file)) continue;
		const path = join(source, file);
		const text = readFileSync(path, "utf8");
		for (const [, specifier] of text.matchAll(/["'`](\.\.?\/[^"'`]*)["'`]/g)) {
			const allowed = only.get(resolve(dirname(path), specifier as string));
			if (allowed !== undefined && allowed !== path) {
				reaching.push(`${file}: ${specifier}`);
			}
		}
	}
	expect(reaching).toEqual([]);
});
