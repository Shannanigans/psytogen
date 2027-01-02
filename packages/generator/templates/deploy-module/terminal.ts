import { spawn } from "node:child_process";
import { refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { environmentPassedOn } from "../../providers/env/env.ts";

type Ended = { readonly exit: number | string; readonly text: string };

const ended = (
	program: string,
	args: readonly string[],
	output: "inherit" | "pipe",
) =>
	Effect.callback<Ended | { readonly unstarted: string }>((resume) => {
		const child = spawn(program, [...args], {
			stdio: [output === "pipe" ? "ignore" : "inherit", output, "inherit"],
			env: environmentPassedOn(),
		});
		let text = "";
		child.stdout?.setEncoding("utf8").on("data", (part) => {
			text += part;
		});
		child.on("error", (error: NodeJS.ErrnoException) =>
			resume(Effect.succeed({ unstarted: error.code ?? "an error" })),
		);
		child.on("close", (code, signal) =>
			resume(Effect.succeed({ exit: code ?? signal ?? "no exit", text })),
		);
		return Effect.sync(() => {
			child.kill();
			child.stdout?.destroy();
			child.unref();
		});
	}).pipe(
		Effect.flatMap((end) =>
			"exit" in end
				? Effect.succeed(end)
				: refuse(
						`${program} was not started (${end.unstarted})`,
						"install it, on this shell's PATH",
						"unavailable",
					),
		),
	);

const well = (
	program: string,
	args: readonly string[],
	{ exit }: Ended,
	mend = "what it printed",
) =>
	exit === 0
		? Effect.void
		: refuse(
				`${[program, ...args].join(" ")} ended with ${exit}`,
				`mend ${mend}, then try again`,
				"unavailable",
			);

export const onTerminal = (program: string, args: readonly string[]) =>
	Effect.flatMap(ended(program, args, "inherit"), (end) =>
		well(program, args, end),
	);

export const askedOnTerminal = (
	program: string,
	args: readonly string[],
	next: string,
) =>
	process.stdin.isTTY && process.stdout.isTTY
		? onTerminal(program, args)
		: refuse(
				`${[program, ...args].join(" ")} asks before it changes anything, and there is no terminal to answer on`,
				next,
			);

export const liveOnTerminal = (program: string, args: readonly string[]) =>
	Effect.flatMap(ended(program, args, "inherit"), (end) =>
		well(
			program,
			args,
			end,
			"what it printed, or what pnpm command deploy.logs prints",
		),
	);

/** As `onTerminal`, for a shell, which ends with whatever its last command did. */
export const shellOnTerminal = (program: string, args: readonly string[]) =>
	Effect.asVoid(ended(program, args, "inherit"));

export const printedBy = (
	program: string,
	args: readonly string[],
	seconds = 60,
) =>
	ended(program, args, "pipe").pipe(
		Effect.timeoutOrElse({
			duration: seconds * 1000,
			orElse: () =>
				refuse(
					`${[program, ...args].join(" ")} did not end within ${seconds} s`,
					"run that line yourself to see what it waits for",
					"unavailable",
				),
		}),
		Effect.flatMap((end) => Effect.as(well(program, args, end), end.text)),
	);
