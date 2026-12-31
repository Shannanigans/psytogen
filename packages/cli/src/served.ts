import {
	type Calling,
	type Refusal,
	type StaleWrite,
	type StoreError,
	staleRefused,
} from "@psytogen/flow";
import { Cause, Effect, Exit } from "effect";
import { firstLineOf } from "./text.js";

export const AS_NOBODY: Calling = { source: "command", user: undefined };

export async function served<O>(
	command: string,
	run: Effect.Effect<O, Refusal | StaleWrite | StoreError>,
	io: { readonly stderr: { write(text: string): unknown } },
	echo: (line: string) => string = (line) => line,
): Promise<{ answer: O } | undefined> {
	const exit = await Effect.runPromiseExit(staleRefused(run, []));
	if (Exit.isSuccess(exit)) return { answer: exit.value };
	const refusal = Cause.findErrorOption(exit.cause);
	if (refusal._tag === "None") {
		io.stderr.write(
			`psytogen: ${echo(firstLineOf(Cause.squash(exit.cause)))}\n`,
		);
		return undefined;
	}
	io.stderr.write(refusalText(command, refusal.value.reason));
	return undefined;
}

export const refusalText = (command: string, reason: string): string =>
	reason
		.split("\n")
		.map(
			(line) =>
				`psytogen: ${line.startsWith(`${command} `) ? line : `${command}: ${line}`}\n`,
		)
		.join("");
