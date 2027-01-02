import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { type Progress, progressIn } from "./progress.js";
import { messageOf } from "./text.js";

const GRACE_MS = 5_000;

export const CLI = fileURLToPath(new URL("../dist/main.js", import.meta.url));

export type Ran = {
	readonly code: number | null;
	readonly out: string;
	readonly err: string;
	readonly cut?: "time" | "size" | "stop";
	readonly failed?: string;
};

export type ChildAsked = {
	readonly argv: readonly string[];
	readonly cwd: string;
	readonly env?: Readonly<Record<string, string>>;
	readonly ms?: number;
	readonly most: number;
	readonly told?: (progress: Progress) => void;
};

export type Child = {
	readonly ended: Promise<Ran>;
	readonly stop: () => void;
};

const running = new Map<ChildProcess, () => void>();

export const childrenRunning = (): number => running.size;

export const stopChildren = (): void => {
	for (const stop of running.values()) stop();
};

export function startChild(asked: ChildAsked): Child {
	const child = spawn(process.execPath, asked.argv, {
		cwd: asked.cwd,
		env: { ...process.env, ...asked.env },
		stdio: [
			"ignore",
			"pipe",
			"pipe",
			...(asked.told === undefined ? [] : (["ipc"] as const)),
		],
	});
	let out = "";
	let err = "";
	let bytes = 0;
	let cut: Ran["cut"];
	let failed: string | undefined;
	let hard: ReturnType<typeof setTimeout> | undefined;
	const stop = (why: NonNullable<Ran["cut"]>) => {
		if (cut !== undefined) return;
		cut = why;
		child.kill("SIGTERM");
		hard = setTimeout(() => child.kill("SIGKILL"), GRACE_MS);
	};
	running.set(child, () => stop("stop"));
	const timer =
		asked.ms === undefined
			? undefined
			: setTimeout(() => stop("time"), asked.ms);
	const taken = (text: string) => {
		bytes += Buffer.byteLength(text);
		if (bytes > asked.most) stop("size");
		return bytes <= asked.most;
	};
	child.stdout?.setEncoding("utf8");
	child.stderr?.setEncoding("utf8");
	child.stdout?.on("data", (text: string) => {
		if (taken(text)) out += text;
	});
	child.stderr?.on("data", (text: string) => {
		if (taken(text)) err += text;
	});
	child.on("message", (message) => {
		const progress = progressIn(message);
		if (progress !== undefined) asked.told?.(progress);
	});
	const ended = new Promise<Ran>((done) => {
		const over = (code: number | null) => {
			running.delete(child);
			clearTimeout(timer);
			clearTimeout(hard);
			done({
				code,
				out,
				err,
				...(cut === undefined ? {} : { cut }),
				...(failed === undefined ? {} : { failed }),
			});
		};
		child.on("close", over);
		child.on("error", (error) => {
			failed = messageOf(error);
			if (child.pid === undefined) over(null);
		});
	});
	return { ended, stop: () => stop("stop") };
}

export const sharedRuns = <A>() => {
	const going = new Map<string, Promise<A>>();
	return (key: string, run: () => Promise<A>): Promise<A> => {
		const held = going.get(key);
		if (held !== undefined) return held;
		const made = run().finally(() => going.delete(key));
		going.set(key, made);
		return made;
	};
};
