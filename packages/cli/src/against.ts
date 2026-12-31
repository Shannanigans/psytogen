import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DiffOutput, DiffSide } from "@psytogen/mapper";
import {
	type Answered,
	type Compared,
	failedAs,
	readAs,
} from "@psytogen/observatory/model";
import { removeLeftovers, rootless } from "./diff.js";
import { firstLine, messageOf } from "./text.js";

export const COMMIT_MS = 60_000;

const GRACE_MS = 5_000;

const HEAP_MB = 2048;

const OUTPUT_BYTES = 64 * 1024 * 1024;

const SAID_BYTES = 8192;

const CLI = fileURLToPath(new URL("../dist/main.js", import.meta.url));

export type MappingFlags = {
	readonly service?: string | undefined;
	readonly include?: readonly string[] | undefined;
	readonly external?: readonly string[] | undefined;
	readonly reader?: string | undefined;
};

export function refusedRef(ref: string): string | undefined {
	if (ref === "") return "--against takes a ref, got none";
	if (ref.startsWith("-"))
		return `--against takes a ref, not an option: ${JSON.stringify(ref)}`;
	if (/[\s\p{Cc}]/u.test(ref))
		return `--against takes a ref with no space or control character, got ${JSON.stringify(ref)}`;
	return undefined;
}

export const gitAt = (root: string): readonly string[] => [
	"-c",
	`core.hooksPath=${devNull}`,
	"-C",
	root,
];

const quietly = (root: string, args: readonly string[]): string | undefined => {
	try {
		return execFileSync("git", [...gitAt(root), ...args], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();
	} catch {
		return undefined;
	}
};

export function mainBranch(root: string): string | undefined {
	const origin = quietly(root, [
		"symbolic-ref",
		"--quiet",
		"--short",
		"refs/remotes/origin/HEAD",
	])?.replace(/^origin\//, "");
	const configured = quietly(root, ["config", "--get", "init.defaultBranch"]);
	return [origin, configured, "main", "master"].find(
		(name) =>
			name !== undefined &&
			name !== "" &&
			refusedRef(name) === undefined &&
			quietly(root, [
				"rev-parse",
				"--verify",
				"--quiet",
				"--end-of-options",
				`refs/heads/${name}`,
			]) !== undefined,
	);
}

export function baseOf(
	root: string,
	against: string | undefined,
): Answered<Compared> {
	const name = against ?? mainBranch(root);
	if (name === undefined)
		return failedAs(
			"no main branch to compare with: start psytogen view with --against <ref>",
		);
	const refused = refusedRef(name);
	if (refused !== undefined) return failedAs(refused);
	const commit = quietly(root, [
		"rev-parse",
		"--verify",
		"--quiet",
		"--end-of-options",
		`${name}^{commit}`,
	]);
	if (commit === undefined || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(commit))
		return failedAs(`"${name}" names no commit`);
	const head =
		quietly(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]) ?? null;
	return readAs({ name, commit, head });
}

const ABSOLUTE = /(?:\/[^\s/'"`:,;()]+){2,}\/?/g;

export function reasonOf(said: string, root: string): string {
	const lines = said
		.split("\n")
		.map((l) => l.trim())
		.filter((l) => l !== "");
	const line =
		lines.findLast((l) => l.startsWith("psytogen: ")) ??
		lines[0] ??
		"it stopped without a word";
	return firstLine(
		rootless(line.replace(/^psytogen: (?:diff: )?/, ""), root).replace(
			ABSOLUTE,
			"…",
		),
	);
}

const running = new Set<ChildProcess>();

export const childrenRunning = (): number => running.size;

export function stopMapping(): void {
	for (const child of running) child.kill("SIGKILL");
}

export function mappedSide(
	root: string,
	ref: string,
	flags: MappingFlags,
	ms = COMMIT_MS,
): Promise<Answered<DiffSide>> {
	const cwd = mkdtempSync(join(tmpdir(), "psytogen-view-"));
	const file = join(cwd, "side.json");
	const args = [
		`--max-old-space-size=${HEAP_MB}`,
		CLI,
		"diff",
		ref,
		ref,
		root,
		"--format",
		"json",
		"--out",
		file,
		...(flags.service === undefined ? [] : ["--service", flags.service]),
		...(flags.include ?? []).flatMap((g) => ["--include", g]),
		...(flags.external ?? []).flatMap((d) => ["--external", d]),
		...(flags.reader === undefined ? [] : ["--reader", flags.reader]),
	];
	return new Promise((done) => {
		const child = spawn(process.execPath, args, {
			cwd,
			stdio: ["ignore", "ignore", "pipe"],
		});
		running.add(child);
		let said = "";
		let stopped: string | undefined;
		let hard: ReturnType<typeof setTimeout> | undefined;
		const stop = (why: string) => {
			if (stopped !== undefined) return;
			stopped = why;
			child.kill("SIGTERM");
			hard = setTimeout(() => child.kill("SIGKILL"), GRACE_MS);
		};
		const timer = setTimeout(() => stop(`took longer than ${ms / 1000} s`), ms);
		child.stderr.on("data", (chunk: Buffer) => {
			if (said.length < SAID_BYTES) said += chunk.toString("utf8");
		});
		child.on("error", (error) => stop(messageOf(error)));
		child.on("close", (code) => {
			running.delete(child);
			clearTimeout(timer);
			clearTimeout(hard);
			if (stopped !== undefined || code !== 0) {
				try {
					removeLeftovers(root);
				} catch {}
			}
			const answer = (): Answered<DiffSide> => {
				if (stopped !== undefined) return failedAs(reasonOf(stopped, root));
				if (code !== 0) return failedAs(reasonOf(said, root));
				try {
					if (statSync(file).size > OUTPUT_BYTES)
						return failedAs("answered more than 64 MiB");
					const output = JSON.parse(readFileSync(file, "utf8")) as DiffOutput;
					return readAs(output.a);
				} catch (error) {
					return failedAs(reasonOf(messageOf(error), root));
				}
			};
			const answered = answer();
			rmSync(cwd, { recursive: true, force: true });
			done(answered);
		});
	});
}
