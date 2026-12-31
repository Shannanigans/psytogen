import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gateway } from "@psytogen/flow";
import { Effect, type Redacted } from "effect";
import {
	DATABASE_URL,
	environmentPassedOn,
	readConfig,
} from "../../../providers/env/env.ts";
import { dropBeside } from "../beside.ts";
import { backupFailed } from "../ports/backup.ts";
import { ON_RESTORED } from "../restored.ts";
import { BackupError, said } from "../said.ts";

const COMMANDS = Object.keys(ON_RESTORED);

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));
const BACKEND = fileURLToPath(new URL("../../../../", import.meta.url));

const runOn = (
	url: Redacted.Redacted<string>,
	what: string,
	file: string,
	args: readonly string[],
	{ cwd = BACKEND, told = false } = {},
): Promise<void> =>
	new Promise((resolve, reject) => {
		const failed = (why: string) =>
			reject(new BackupError(`${what} ${why}, its own line above`));
		const child = spawn(file, args, {
			cwd,
			env: environmentPassedOn(url),
			stdio: ["ignore", told ? process.stderr : "ignore", "inherit"],
		});
		child.once("error", () => failed("could not be started"));
		child.once("exit", (code, signal) =>
			code === 0 ? resolve() : failed(`ended with ${code ?? signal}`),
		);
	});

const tellCause = (url: Redacted.Redacted<string>): Promise<void> =>
	new Promise((resolve) => {
		execFile(
			"node_modules/.bin/psytogen",
			["plan", "--why-failed"],
			{ cwd: ROOT, env: environmentPassedOn(url) },
			(_, stdout) => {
				const [cause] = stdout.split("\n");
				if (cause) console.error(`backup: ${cause}`);
				resolve();
			},
		);
	});

const byHand = (asked: object, drop: readonly string[]) =>
	[
		`run ${COMMANDS.map((command) => `pnpm command ${command} '${JSON.stringify(asked)}'`).join(" and ")} until each ends well`,
		...drop,
	].join(", then ");

export const settle = gateway(
	(
		{
			beside,
			fresh,
			drop = [],
		}: {
			readonly beside?: Redacted.Redacted<string>;
			readonly fresh: boolean;
			readonly drop?: readonly string[];
		},
		asked: { readonly since: string; readonly before: string },
	) =>
		COMMANDS.length === 0
			? Effect.void
			: Effect.tryPromise({
					try: async () => {
						const url = beside ?? readConfig(DATABASE_URL);
						if (beside === undefined) {
							console.error(
								`backup: the restored database is in use; one last step now. If this ends before it answers, ${byHand(asked, drop)}`,
							);
						}
						try {
							if (fresh) {
								await runOn(
									url,
									"prisma migrate deploy",
									"node_modules/.bin/prisma",
									["migrate", "deploy"],
								).catch(async (error) => {
									await tellCause(url);
									throw error;
								});
								await runOn(
									url,
									"psytogen backfill",
									"node_modules/.bin/psytogen",
									["backfill"],
									{ cwd: ROOT, told: true },
								);
							}
							for (const command of COMMANDS) {
								await runOn(
									url,
									command,
									process.execPath,
									[
										"src/wiring/command-runner/main.ts",
										command,
										JSON.stringify(asked),
									],
									{ told: true },
								);
							}
						} catch (error) {
							if (beside !== undefined)
								await dropBeside(beside).catch(() => {});
							throw error;
						}
					},
					catch: said,
				}).pipe(
					Effect.catch((why) =>
						backupFailed(
							beside === undefined
								? `the database is restored and in use, and not yet as it must be: ${byHand(asked, drop)}`
								: "the copy was not restored, and the database in use is as it was",
							why,
						),
					),
				),
	{ sends: false, reaches: "the database server" },
);
