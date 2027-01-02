#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { hearProgress } from "./progress.js";

const argv = process.argv.slice(2);

const OPENERS: Readonly<Record<string, readonly string[]>> = {
	darwin: ["open"],
	win32: ["rundll32", "url.dll,FileProtocolHandler"],
};

function opened(url: string): void {
	const [command = "xdg-open", ...args] = OPENERS[process.platform] ?? [];
	spawn(command, [...args, url], { stdio: "ignore", detached: true })
		.on("error", () => undefined)
		.unref();
}

function ask(question: string): Promise<string | undefined> {
	return new Promise((resolve) => {
		const lines = createInterface({
			input: process.stdin,
			output: process.stdout,
		});
		const ended = () => {
			process.stdout.write("\n");
			resolve(undefined);
		};
		lines.once("close", ended);
		lines.question(question, (answer) => {
			lines.off("close", ended);
			lines.close();
			resolve(answer);
		});
	});
}

if (process.send !== undefined)
	hearProgress((progress) => {
		if (process.connected) process.send?.(progress);
	});

// Dynamic: beside a package of another build it cannot load, and the catch says why.
const loaded = await import("./run.js").catch(async (error: unknown) => {
	const { mixedInstallHere } = await import("./install.js");
	let mixed: string | undefined;
	try {
		mixed = mixedInstallHere();
	} catch {
		throw error;
	}
	if (mixed === undefined) throw error;
	process.stderr.write(`psytogen: ${mixed}\n`);
	return undefined;
});
process.exitCode =
	loaded === undefined
		? 2
		: await loaded.run(argv, {
				stdout: process.stdout,
				stderr: process.stderr,
				cwd: process.cwd(),
				env: process.env,
				open: opened,
				...(process.stdin.isTTY && process.stdout.isTTY ? { ask } : {}),
			});
