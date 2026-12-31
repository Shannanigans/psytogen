import { execFile } from "node:child_process";
import { join } from "node:path";
import { refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { firstLine, redact } from "./text.js";

const ENDS_WITHIN = 60_000;

export const prismaMigrate = (
	service: string,
	databaseUrl: string,
	args: readonly string[],
): Effect.Effect<{ readonly ok: boolean; readonly said: string }> =>
	Effect.promise(
		() =>
			new Promise((answer) =>
				execFile(
					join(service, "node_modules/.bin/prisma"),
					["migrate", ...args],
					{
						cwd: service,
						env: {
							...process.env,
							DATABASE_URL: databaseUrl,
							NO_COLOR: "1",
							PRISMA_HIDE_UPDATE_MESSAGE: "1",
						},
						timeout: ENDS_WITHIN,
					},
					(error, stdout, stderr) =>
						answer({
							ok: error === null,
							said: `${stdout}\n${stderr}\n${error?.message ?? ""}`,
						}),
				),
			),
	);

export const refusedBy = (said: string, databaseUrl: string, what: string) => {
	const why = /^.*(?:Error:|ENOENT).*$/m.exec(said)?.[0] ?? "no answer";
	return refuse(
		`${what}: ${redact(firstLine(why), databaseUrl)}`,
		"start the database, or run it in the project, its packages installed",
		"unavailable",
	);
};
