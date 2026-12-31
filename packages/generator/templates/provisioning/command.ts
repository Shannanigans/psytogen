import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import {
	type CommandIo,
	type Refusal,
	runService,
	type Store,
} from "@psytogen/flow";
import { Effect, Redacted, Schema } from "effect";
import type { Command } from "../../../providers/command/command.ts";
import { ROLES } from "../../../providers/procedures/roles.ts";
import type { Auth } from "../auth.ts";
import { signInLibrary } from "../library.ts";
import type { RoleAnswer } from "../repository.ts";
import { provision as authProvision } from "../services/provision.ts";

export type Accounts = {
	held(email: string): Promise<boolean>;
};

export type Provide = (
	input: typeof authProvision.input.Type,
) => Promise<RoleAnswer | Refusal>;

export function fromLibrary(auth: Auth): Accounts {
	return {
		held: async (email) =>
			(await (await auth.$context).internalAdapter.findUserByEmail(email))?.user
				.emailVerified === true,
	};
}

export function provided(store: Store | undefined): Provide {
	return async (input) => {
		if (store === undefined) {
			throw new Error("the command was handed no store");
		}
		const ran = await Effect.runPromise(
			Effect.result(
				runService(
					authProvision,
					input,
					{ source: "command", user: undefined },
					store,
				),
			),
		);
		if (ran._tag === "Success") return ran.success;
		if (ran.failure instanceof Error) throw ran.failure;
		return ran.failure;
	};
}

export async function passwordFrom(
	input: NodeJS.ReadStream,
	prompt: { write(text: string): unknown },
): Promise<string | undefined> {
	const typed = input.isTTY === true;
	const lines = createInterface({
		input,
		// readline echoes typed keys to its output; discarding it is what keeps the password unseen.
		output: new Writable({ write: (_chunk, _encoding, done) => done() }),
		terminal: typed,
	});
	lines.on("SIGINT", () => lines.close());
	try {
		const line = lines[Symbol.asyncIterator]().next();
		if (typed) prompt.write("password (not shown): ");
		const first = await line;
		return first.done === true ? undefined : first.value;
	} finally {
		lines.close();
		if (typed) prompt.write("\n");
	}
}

const isEmail = Schema.is(
	Schema.String.check(
		Schema.isPattern(
			/^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/,
		),
	),
);

const USAGE =
	"user <email> [<role>] makes a user, its password read from standard input; role <email> <role> shows the account holding the email, and role <email> <role> <id> gives that account the role";

function reported(error: unknown): string {
	const said: string[] = [];
	let at: unknown = error;
	for (let depth = 0; at !== undefined && depth < 4; depth += 1) {
		const text = at instanceof Error ? at.message : String(at);
		const last = text
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "")
			.at(-1);
		if (last !== undefined && !said.includes(last)) said.push(last);
		at = at instanceof Error ? at.cause : undefined;
	}
	const report =
		said.length === 0 ? "an error with no message" : said.join(": ");
	const code = (error as { code?: unknown } | null)?.code;
	return typeof code === "string" ? `${report} (${code})` : report;
}

export async function provision(
	io: CommandIo,
	accounts: () => Accounts,
	password: () => Promise<string | undefined>,
	provide: Provide,
): Promise<number> {
	try {
		return await answer(io, accounts, password, provide);
	} catch (error) {
		io.stderr.write(`auth.provision: ${reported(error)}\n`);
		return 1;
	}
}

async function answer(
	io: CommandIo,
	accounts: () => Accounts,
	password: () => Promise<string | undefined>,
	provide: Provide,
): Promise<number> {
	const said = (text: string, code: number): number => {
		(code === 0 ? io.stdout : io.stderr).write(`auth.provision: ${text}\n`);
		return code;
	};
	const [verb, given, role, id, ...more] = io.args;
	if (
		(verb !== "user" && verb !== "role") ||
		given === undefined ||
		more.length > 0 ||
		(verb === "role" ? role === undefined : id !== undefined)
	) {
		return said(USAGE, 2);
	}
	const email = given.toLowerCase();
	if (!isEmail(email)) {
		return said(`the second argument is not an email; ${USAGE}`, 2);
	}
	if (role !== undefined && !ROLES.includes(role)) {
		return said(
			`the third argument is not a role of roles.ts's (${ROLES.join(", ")}); ${USAGE}`,
			2,
		);
	}
	if (verb === "role") {
		if (role === undefined) return said(USAGE, 2);
		const set = await provide({ email, id, role });
		if (!("reason" in set)) {
			if (set.given) {
				return said(`${email}, id ${set.id}, now holds the role ${role}`, 0);
			}
			said(
				`${email} is held by the account ${set.id}, joined ${set.joined.slice(0, 10)}, ${set.signedIn ? "signed in now" : "not signed in now"}, holding ${set.role === null ? "no role" : `the role ${set.role}`}`,
				0,
			);
			return said(
				`no role is given yet; if that account is the person meant: pnpm command auth.provision role ${email} ${role} ${set.id}`,
				0,
			);
		}
		return said(
			set.kind === "not found" && id === undefined
				? `${set.reason}; make one: pnpm command auth.provision user ${email} ${role}`
				: `${set.reason}; ${set.next}`,
			1,
		);
	}
	if (await accounts().held(email)) {
		return said(
			`a user already holds ${email}; to give them a role: pnpm command auth.provision role ${email} <role>`,
			1,
		);
	}
	const typed = await password();
	if (typed === undefined || typed === "") {
		return said(
			"no password was read from standard input; type it at the prompt, or pipe it in",
			2,
		);
	}
	const made = await provide({
		email,
		role: role ?? null,
		password: Redacted.make(typed),
	});
	if ("reason" in made) {
		return made.kind === "invalid"
			? said(made.reason, 2)
			: said(`${made.reason}; ${made.next}`, 1);
	}
	return said(
		`made ${email}, id ${made.id}, ${role === undefined ? "holding no role" : `holding the role ${role}`}`,
		0,
	);
}

export const command: Command = {
	name: "auth.provision",
	run: (io) =>
		provision(
			io,
			() => fromLibrary(signInLibrary()),
			() => passwordFrom(process.stdin, io.stderr),
			provided(io.store),
		),
};
