import { spawnSync } from "node:child_process";
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrationName } from "@psytogen/generator";
import { place, placeOf, sameButFrame, VENDOR } from "@psytogen/mapper";
import { formatterOf } from "./commands/parse.js";
import { type Drift, releasesOf } from "./drift.js";
import type { Environment } from "./inputs.js";
import { RECIPE, type RecipeCommand, recipeCommands } from "./recipe.js";
import { type ExitingSignals, SIGNALS, turn } from "./signals.js";
import { firstLine } from "./text.js";

const UNCOMPARED = [`${VENDOR}/`, RECIPE] as const;

const uncompared = (path: string): boolean =>
	UNCOMPARED.some((left) =>
		left.endsWith("/") ? path.startsWith(left) : path === left,
	);

function filesUnder(directory: string, under = ""): string[] {
	return readdirSync(join(directory, under), { withFileTypes: true }).flatMap(
		(entry) => {
			const path = under === "" ? entry.name : `${under}/${entry.name}`;
			if (entry.isDirectory()) return filesUnder(directory, path);
			return entry.isFile() && !uncompared(path) ? [path] : [];
		},
	);
}

const sameFile = (theirs: Buffer, ours: Buffer, migration: boolean): boolean =>
	theirs.equals(ours) ||
	(migration && sameButFrame(String(theirs), String(ours)));

function driftOf(root: string, replay: string): Omit<Drift, "recipe" | "kept"> {
	const migrations = place("migrations");
	const held = statSync(join(root, migrations), { throwIfNoEntry: false });
	const named = new Map<string, string>();
	if (held?.isDirectory() === true) {
		for (const directory of readdirSync(join(root, migrations)).sort()) {
			const name = migrationName(directory);
			if (!named.has(name)) named.set(name, directory);
		}
	}
	const changed: string[] = [];
	const absent: string[] = [];
	let same = 0;
	const files = filesUnder(replay).sort();
	for (const file of files) {
		let at = file;
		if (placeOf(file) === "migration") {
			const directory = named.get(
				migrationName(file.slice(migrations.length + 1).split("/")[0] ?? ""),
			);
			if (directory === undefined) {
				absent.push(file);
				continue;
			}
			at = place("migration", { migration: directory });
		}
		const theirs = statSync(join(root, at), { throwIfNoEntry: false });
		if (theirs === undefined) absent.push(at);
		else if (
			theirs.isFile() &&
			sameFile(
				readFileSync(join(root, at)),
				readFileSync(join(replay, file)),
				placeOf(file) === "migration",
			)
		)
			same += 1;
		else changed.push(at);
	}
	const replayed = recipeCommands(readFileSync(join(replay, RECIPE), "utf8"));
	return {
		replayedBy: releasesOf(
			"commands" in replayed ? replayed.commands : [],
		).join(", "),
		compared: files.length,
		same,
		changed,
		absent,
	};
}

const BINARY = fileURLToPath(new URL("../dist/main.js", import.meta.url));

export async function replayIn(
	directory: string,
	commands: readonly RecipeCommand[],
	release: string | undefined,
	root: string,
	env: Environment | undefined,
): Promise<{ command: RecipeCommand; said: string } | undefined> {
	for (const command of commands) {
		const made = command.words[0] === "new";
		const ran = spawnSync(
			process.execPath,
			[
				BINARY,
				...command.words,
				...(made
					? [
							...(release === undefined ? [] : ["--psytogen", release]),
							...["--dir", "."],
						]
					: ["."]),
			],
			{
				cwd: directory,
				encoding: "utf8",
				stdio: ["ignore", "ignore", "pipe"],
				...(env === undefined ? {} : { env }),
			},
		);
		await turn();
		if (ran.status !== 0) {
			const said = firstLine(ran.stderr ?? "").replace(/^psytogen: /, "");
			return {
				command,
				said:
					said !== ""
						? said
						: ran.error !== undefined
							? firstLine(ran.error.message)
							: `exit ${ran.status ?? ran.signal}`,
			};
		}
		if (made && formatterOf(root) !== undefined) {
			symlinkSync(
				join(root, "node_modules"),
				join(directory, "node_modules"),
				"dir",
			);
		}
	}
	return undefined;
}

export async function replayedBeside(
	root: string,
	commands: readonly RecipeCommand[],
	release: string | undefined,
	env: Environment | undefined,
	keep: boolean,
	signals: ExitingSignals | undefined,
): Promise<
	| { refused: { command: RecipeCommand; said: string }; kept?: string }
	| { compared: Omit<Drift, "recipe" | "kept">; kept?: string }
> {
	let directory: string | undefined;
	const removed = () => {
		if (directory !== undefined) {
			rmSync(directory, { recursive: true, force: true });
		}
	};
	const listeners = SIGNALS.map(([signal, n]) => {
		const listener = () => {
			removed();
			signals?.exit(128 + n);
		};
		return [signal, listener] as const;
	});
	for (const [signal, listener] of listeners) signals?.on(signal, listener);
	let kept: string | undefined;
	try {
		directory = mkdtempSync(join(tmpdir(), "psytogen-drift-"));
		const refused = await replayIn(directory, commands, release, root, env);
		const answer =
			refused !== undefined
				? { refused }
				: { compared: driftOf(root, directory) };
		if (keep) kept = directory;
		return kept === undefined ? answer : { ...answer, kept };
	} finally {
		if (kept === undefined) removed();
		await turn();
		for (const [signal, listener] of listeners) signals?.off(signal, listener);
	}
}
