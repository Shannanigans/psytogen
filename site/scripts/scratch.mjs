import { spawnSync } from "node:child_process";

export const PROJECT = "my-dispatch-app";
export const VERSION = "0.14.0";

export const wordsOf = (line) =>
	[...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);

export function ran(cwd, command, args, env = {}) {
	return spawnSync(command, args, {
		cwd,
		env: { ...process.env, ...env },
		encoding: "utf8",
		maxBuffer: 1 << 28,
	});
}

export function run(cwd, command, args, env) {
	const done = ran(cwd, command, args, env);
	if (done.status !== 0)
		throw new Error(
			`${command} ${args.join(" ")}: exit ${done.status}\n${done.stdout}${done.stderr}`,
		);
	return done.stdout;
}

/** A project as `new` writes it, in a directory of its own under `parent`. */
export function newProject(parent, line) {
	const command = ["dlx", `@psytogen/cli@${VERSION}`, ...wordsOf(line)];
	return `$ pnpm ${command.join(" ")}\n${run(parent, "pnpm", command)}`;
}
