import text from "../printed/commands.json?raw";
import { COMMANDS, type Command } from "./groups.ts";

export type Mark = "+" | "~" | "·";

interface Touches {
	readonly run?: string;
	readonly writes: readonly number[];
	readonly inserts: readonly number[];
	readonly reads: readonly number[];
}

const printed: {
	readonly project: string;
	readonly files: readonly string[];
	readonly commands: Readonly<Record<string, Touches>>;
} = JSON.parse(text);

export const PROJECT = printed.project;
export const FILES = printed.files;

export function printedOf(command: Command): Touches {
	const held = printed.commands[command];
	if (held === undefined) throw new Error(`${command}: nothing printed`);
	return held;
}

const fileAt = (at: number): string => FILES[at] ?? "";

/** The files a command touches: written, inserted into, or read. */
export function marksOf(command: Command): ReadonlyMap<string, Mark> {
	const { writes, inserts, reads } = printedOf(command);
	return new Map<string, Mark>([
		...reads.map((at) => [fileAt(at), "·"] as const),
		...inserts.map((at) => [fileAt(at), "~"] as const),
		...writes.map((at) => [fileAt(at), "+"] as const),
	]);
}

const within = (file: string, path: string) =>
	file === path || file.startsWith(`${path}/`);

export function countUnder(
	marks: ReadonlyMap<string, Mark>,
	path: string,
): number {
	return [...marks.keys()].filter((file) => within(file, path)).length;
}

export interface Touch {
	readonly written: number;
	readonly insertsAlone: boolean;
}

/** The commands that touch a file, or anything under a directory. */
export function commandsOf(path: string): ReadonlyMap<Command, Touch> {
	return new Map(
		COMMANDS.flatMap((command): [Command, Touch][] => {
			const under = [...marksOf(command)].filter(([file]) =>
				within(file, path),
			);
			if (under.length === 0) return [];
			const written = under.filter(([, mark]) => mark !== "·");
			return [
				[
					command,
					{
						written: written.length,
						insertsAlone: written.every(([, mark]) => mark === "~"),
					},
				],
			];
		}),
	);
}

export interface Entry {
	readonly name: string;
	readonly path: string;
	readonly depth: number;
	readonly directory: boolean;
}

interface Directory {
	readonly directories: Map<string, Directory>;
	readonly files: string[];
}

const empty = (): Directory => ({ directories: new Map(), files: [] });

const TREE = FILES.reduce((root, file) => {
	const names = file.split("/");
	const name = names.pop() ?? "";
	let at = root;
	for (const each of names) {
		const next = at.directories.get(each) ?? empty();
		at.directories.set(each, next);
		at = next;
	}
	at.files.push(name);
	return root;
}, empty());

const byName = (a: string, b: string) => a.localeCompare(b, "en");

export function entriesOf(open: ReadonlySet<string>): readonly Entry[] {
	const walk = (at: Directory, above: string, depth: number): Entry[] => [
		...[...at.directories.keys()].sort(byName).flatMap((name) => {
			const path = `${above}${name}`;
			const held = at.directories.get(name) ?? empty();
			return [
				{ name, path, depth, directory: true },
				...(open.has(path) ? walk(held, `${path}/`, depth + 1) : []),
			];
		}),
		...[...at.files].sort(byName).map((name) => ({
			name,
			path: `${above}${name}`,
			depth,
			directory: false,
		})),
	];
	return walk(TREE, "", 0);
}

const MANY = 60;

/** The directories opened to show what a command touches: three deep where it touches many files. */
export function openAbove(
	path: string,
	open: ReadonlySet<string>,
): ReadonlySet<string> {
	const names = path.split("/").slice(0, -1);
	return new Set([
		...open,
		...names.map((_, i) => names.slice(0, i + 1).join("/")),
	]);
}

export function openFor(command: Command): ReadonlySet<string> {
	const marks = marksOf(command);
	if (marks.size === 0)
		return new Set(["backend", "backend/src", "backend/src/modules"]);
	const open = new Set<string>();
	for (const file of marks.keys()) {
		const names = file.split("/");
		const deep = Math.min(
			names.length - 1,
			marks.size > MANY ? 3 : names.length,
		);
		for (let n = 1; n <= deep; n += 1) open.add(names.slice(0, n).join("/"));
	}
	return open;
}

const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

export function saysOf(command: Command): string {
	const { run, writes, inserts, reads } = printedOf(command);
	if (run === undefined)
		return "is not shown on the files: what it reads has not been traced";
	if (writes.length > 0)
		return `writes ${files(writes.length)}${inserts.length > 0 ? `, inserts into ${inserts.length}` : ""}`;
	if (inserts.length > 0) return `rewrites ${files(inserts.length)}`;
	return `reads ${files(reads.length)}, writes none`;
}
