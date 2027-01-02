import { type CommandIo, describeFailure, shown } from "@psytogen/flow";
import { COMMANDS as orderCommands } from "../../modules/Order/commands/index.ts";
import type { Command } from "../../providers/command/command.ts";
// psytogen:registry-imports

export const commands: readonly Command[] = [
	...orderCommands,
	// psytogen:registries
];

export type UserOf = (id: string) => Promise<CommandIo["user"]>;

function actingAs(
	argv: readonly string[],
): { readonly rest: string[]; readonly as: string | undefined } | string {
	const rest: string[] = [];
	let as: string | undefined;
	for (let at = 0; at < argv.length; at++) {
		const each = argv[at] as string;
		if (each !== "--as" && !each.startsWith("--as=")) {
			rest.push(each);
			continue;
		}
		if (as !== undefined) return "--as is given twice; name one user";
		const id = each === "--as" ? argv[++at] : each.slice("--as=".length);
		if (id === undefined || id === "") {
			return "--as takes the id of the user the command acts as: pnpm command <key>.<name> --as <user id> [args]";
		}
		as = id;
	}
	return { rest, as };
}

const HELP = ["--help", "-h"];

export function runsACommand(
	argv: readonly string[],
	registered: readonly Command[] = commands,
	users = true,
): boolean {
	const line = actingAs(argv);
	return (
		typeof line !== "string" &&
		(users || line.as === undefined) &&
		registered.some((each) => each.name === line.rest[0])
	);
}

export async function runCommand(
	argv: readonly string[],
	io: Omit<CommandIo, "args" | "user">,
	registered: readonly Command[] = commands,
	userOf?: UserOf,
): Promise<number> {
	const line = actingAs(argv);
	if (typeof line === "string") {
		io.stderr.write(`command: ${line}\n`);
		return 2;
	}
	const [name, ...args] = line.rest;
	const names = registered.map((each) => each.name).sort();
	const listed = names.length === 0 ? "none" : names.join(", ");
	if (HELP.includes(name ?? "")) {
		io.stdout.write(
			`pnpm command <key>.<name> [args]; the commands are ${listed}\n`,
		);
		return 0;
	}
	const command = registered.find((each) => each.name === name);
	if (command === undefined) {
		const asked =
			name === undefined ? "no command named" : `no command "${name}"`;
		io.stderr.write(`command: ${asked}; the commands are ${listed}\n`);
		return 2;
	}
	let user: CommandIo["user"];
	if (line.as !== undefined) {
		if (userOf === undefined) {
			io.stderr.write(
				"command: --as names a user, and this project has none: run the command without --as\n",
			);
			return 2;
		}
		try {
			user = await userOf(line.as);
		} catch (error) {
			io.stderr.write(
				`command: --as ${shown(line.as)}: ${describeFailure(error)}\n`,
			);
			return 1;
		}
		if (user === undefined) {
			io.stderr.write(
				`command: --as ${shown(line.as)} names no user, so nothing ran; give the id of a user who has signed up\n`,
			);
			return 2;
		}
	}
	try {
		return await command.run({ ...io, args, user });
	} catch (error) {
		io.stderr.write(`command: ${command.name}: ${describeFailure(error)}\n`);
		return 1;
	}
}

export async function started(
	stderr: CommandIo["stderr"],
	start: () => Promise<number>,
): Promise<number> {
	try {
		return await start();
	} catch (error) {
		stderr.write(`command: ${describeFailure(error)}\n`);
		return 1;
	}
}
