import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { devNull, hostname, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { processAlive } from "@psytogen/flow";
import {
	type CheckOutput,
	type DiffOutput,
	type DiffSide,
	diffManifests,
	diffReadings,
	type Manifest,
	type ReaderName,
	SERVICE_DECLARATION,
} from "@psytogen/mapper";
import {
	discoverPackages,
	runPipeline,
	serviceCandidates,
	severalServices,
} from "./pipeline.js";
import { type ExitingSignals, SIGNALS, turn } from "./signals.js";
import { firstLineOf, messageOf } from "./text.js";
import { worktreesOf } from "./worktrees.js";

export function mapperDirectory(): string {
	const entry = fileURLToPath(import.meta.resolve("@psytogen/mapper"));
	return dirname(dirname(entry));
}

export const WORKTREE = ":worktree";

export type DiffOptions = {
	service?: string | undefined;
	include?: readonly string[] | undefined;
	external?: readonly string[] | undefined;
	reader?: ReaderName | undefined;
	signals?: ExitingSignals | undefined;
};

type RunOptions = Pick<DiffOptions, "include" | "external" | "reader">;

type At = { manifest: Manifest; service: string | null; check?: CheckOutput };

type Found = { side: DiffSide; service: string | null };

function git(hooks: string, cwd: string, args: readonly string[]): string {
	try {
		return execFileSync(
			"git",
			["-c", `core.hooksPath=${hooks}`, "-C", cwd, ...args],
			{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
		);
	} catch (error) {
		const stderr = (error as { stderr?: unknown }).stderr;
		const line =
			typeof stderr === "string" && stderr.trim() !== ""
				? (stderr.trim().split("\n")[0] ?? "")
				: messageOf(error);
		throw new Error(line);
	}
}

function servicePath(service: string): string {
	let p = service.split("\\").join("/");
	while (p.startsWith("./")) p = p.slice(2);
	while (p.endsWith("/")) p = p.slice(0, -1);
	return p === "." ? "" : p;
}

function emptyManifest(service: string): Manifest {
	return {
		version: 3,
		service: { name: "", path: service },
		layers: [],
		clients: [],
		stores: [],
		modules: [],
		unmanaged: { modules: [], files: [] },
	};
}

async function sideAt(
	root: string,
	service: string | undefined,
	options: RunOptions,
	ref: string,
): Promise<At> {
	let dir = service;
	if (dir === undefined) {
		const candidates = serviceCandidates(root);
		if (candidates.length > 1) {
			throw new Error(`${ref}: ${severalServices("the root", candidates)}`);
		}
		dir = candidates[0];
		if (dir === undefined)
			return { manifest: emptyManifest(""), service: null };
	}
	if (!existsSync(join(root, dir, SERVICE_DECLARATION))) {
		return { manifest: emptyManifest(dir), service: null };
	}
	try {
		const { manifest, output } = await runPipeline(root, {
			service: dir,
			include: options.include,
			external: options.external,
			reader: options.reader,
		});
		return { manifest, service: dir, check: output };
	} catch (error) {
		throw new Error(`${ref}: ${rootless(firstLineOf(error), root)}`);
	}
}

function realOf(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

export function rootless(line: string, root: string): string {
	let out = line;
	for (const path of [root, realOf(root)].sort((a, b) => b.length - a.length))
		out = out.split(path).join(".");
	return out;
}

function sideOf(ref: string, commit: string | null, at: At): DiffSide {
	return {
		ref,
		commit,
		manifest: at.manifest,
		...(at.service === null ? { declared: false as const } : {}),
		...(at.check === undefined ? {} : { check: at.check }),
	};
}

type Held = {
	readonly root: string;
	readonly tmp: string;
	readonly hooks: string;
	readonly tree: string;
	added: boolean;
};

const PREFIX = "psytogen-diff-";

const RECORD = "run.json";

function release(held: Held): unknown {
	let failure: unknown;
	if (held.added) {
		try {
			git(held.hooks, held.root, ["worktree", "remove", "--force", held.tree]);
		} catch (error) {
			failure = error;
		}
		held.added = false;
	}
	rmSync(held.tmp, { recursive: true, force: true });
	return failure;
}

function exportDirectories(exports: unknown): string[] {
	const found = new Set<string>();
	const visit = (value: unknown): void => {
		if (typeof value === "string") {
			const [first, second] = value.split("/");
			if (first === "." && second !== undefined && !second.includes("*"))
				found.add(second);
		} else if (Array.isArray(value)) value.forEach(visit);
		else if (typeof value === "object" && value !== null)
			Object.values(value).forEach(visit);
	};
	visit(exports);
	return [...found].sort();
}

function linkMapper(tree: string): void {
	let packages: Record<string, string>;
	try {
		packages = discoverPackages(tree, []);
	} catch {
		return;
	}
	const dir = packages["@psytogen/mapper"];
	if (dir === undefined) return;
	let exports: unknown;
	try {
		exports = (
			JSON.parse(readFileSync(join(tree, dir, "package.json"), "utf8")) as {
				exports?: unknown;
			}
		).exports;
	} catch {
		return;
	}
	const running = mapperDirectory();
	for (const name of exportDirectories(exports)) {
		const at = join(tree, dir, name);
		const built = join(running, name);
		if (!existsSync(at) && existsSync(built)) symlinkSync(built, at, "dir");
	}
}

export function removeLeftovers(root: string): void {
	const under = realOf(tmpdir());
	let names: string[];
	try {
		names = readdirSync(under);
	} catch {
		names = [];
	}
	const host = hostname();
	for (const name of names) {
		if (!name.startsWith(PREFIX)) continue;
		const at = join(under, name);
		let record: unknown;
		try {
			record = JSON.parse(readFileSync(join(at, RECORD), "utf8"));
		} catch {
			continue;
		}
		if (typeof record !== "object" || record === null) continue;
		const { host: of, pid, root: from } = record as Record<string, unknown>;
		if (of !== host || typeof pid !== "number" || processAlive(pid)) continue;
		if (typeof from === "string") {
			try {
				git(devNull, from, ["worktree", "remove", "--force", join(at, "tree")]);
			} catch {}
		}
		try {
			for (const entry of readdirSync(at))
				if (entry !== RECORD)
					rmSync(join(at, entry), { recursive: true, force: true });
			rmSync(at, { recursive: true, force: true });
		} catch {}
	}
	let listed: string;
	try {
		listed = git(devNull, root, ["worktree", "list", "--porcelain", "-z"]);
	} catch {
		return;
	}
	const missing = worktreesOf(listed).some(
		({ path }) =>
			/\/psytogen-diff-[^/]+\/tree$/.test(path) && !existsSync(path),
	);
	if (!missing) return;
	try {
		git(devNull, root, ["worktree", "prune"]);
	} catch {}
}

async function side(
	root: string,
	ref: string,
	service: string | undefined,
	options: RunOptions,
	holding: Set<Held>,
): Promise<Found> {
	if (ref === WORKTREE) {
		const at = await sideAt(root, service, options, ref);
		await turn();
		return {
			side: sideOf(ref, null, at),
			service: at.service,
		};
	}
	const tmp = realpathSync(mkdtempSync(join(tmpdir(), PREFIX)));
	const held: Held = {
		root,
		tmp,
		hooks: join(tmp, "hooks"),
		tree: join(tmp, "tree"),
		added: false,
	};
	holding.add(held);
	const { hooks, tree } = held;
	let removal: unknown;
	let result: Found;
	try {
		// First: the next run removes what a killed one left by this record.
		writeFileSync(
			join(tmp, RECORD),
			`${JSON.stringify({ host: hostname(), pid: process.pid, root })}\n`,
		);
		mkdirSync(hooks);
		let prefix: string;
		try {
			prefix = git(hooks, root, ["rev-parse", "--show-prefix"]).trim();
		} catch (error) {
			throw new Error(
				`${root} is not inside a git repository: ${messageOf(error)}`,
			);
		}
		let commit: string;
		try {
			commit = git(hooks, root, [
				"rev-parse",
				"--verify",
				"--end-of-options",
				`${ref}^{commit}`,
			]).trim();
		} catch {
			throw new Error(`"${ref}" names no commit`);
		}
		mkdirSync(join(tmp, "node_modules", "@psytogen"), { recursive: true });
		symlinkSync(
			mapperDirectory(),
			join(tmp, "node_modules", "@psytogen", "mapper"),
			"dir",
		);
		try {
			git(hooks, root, ["worktree", "add", "--detach", tree, commit]);
			held.added = true;
		} catch (error) {
			throw new Error(`${ref}: ${messageOf(error)}`);
		}
		linkMapper(tree);
		// A signal's listener runs only as the loop turns, never inside a git call.
		await turn();
		const at = await sideAt(join(tree, prefix), service, options, ref);
		await turn();
		result = {
			side: sideOf(ref, commit, at),
			service: at.service,
		};
	} finally {
		holding.delete(held);
		removal = release(held);
	}
	if (removal !== undefined) {
		throw new Error(
			`${ref}: the temporary worktree could not be removed: ${messageOf(removal)}`,
		);
	}
	return result;
}

export async function diffRefs(
	root: string,
	refA: string,
	refB: string,
	options: DiffOptions = {},
): Promise<DiffOutput> {
	const absolute = resolve(root);
	const service =
		options.service === undefined ? undefined : servicePath(options.service);
	const run: RunOptions = {
		include: options.include,
		external: options.external,
		reader: options.reader,
	};
	const holding = new Set<Held>();
	const { signals } = options;
	const listeners = SIGNALS.map(([signal, n]) => {
		const listener = () => {
			for (const held of holding) {
				try {
					release(held);
				} catch {}
			}
			holding.clear();
			signals?.exit(128 + n);
		};
		return [signal, listener] as const;
	});
	for (const [signal, listener] of listeners) signals?.on(signal, listener);
	try {
		if (refA !== WORKTREE || refB !== WORKTREE) removeLeftovers(absolute);
		return await differenceOf(absolute, refA, refB, service, run, holding);
	} finally {
		await turn();
		for (const [signal, listener] of listeners) signals?.off(signal, listener);
	}
}

async function differenceOf(
	absolute: string,
	refA: string,
	refB: string,
	service: string | undefined,
	run: RunOptions,
	holding: Set<Held>,
): Promise<DiffOutput> {
	const foundA = await side(absolute, refA, service, run, holding);
	const foundB =
		refB === refA ? foundA : await side(absolute, refB, service, run, holding);
	if (foundA.service === null && foundB.service === null) {
		throw new Error(
			service === undefined
				? `neither ${refA} nor ${refB} holds a psytogen.ts at the root or in a directory directly under it; name the service with --service`
				: `neither ${refA} nor ${refB} holds ${service === "" ? "" : `${service}/`}psytogen.ts`,
		);
	}
	if (
		foundA.service !== null &&
		foundB.service !== null &&
		foundA.service !== foundB.service
	) {
		const name = (dir: string) => (dir === "" ? "the root" : `"${dir}"`);
		throw new Error(
			`the two sides declare different services: ${refA} at ${name(foundA.service)}, ${refB} at ${name(foundB.service)}; name one with --service`,
		);
	}
	return differenceBetween(foundA.side, foundB.side);
}

export function differenceBetween(a: DiffSide, b: DiffSide): DiffOutput {
	const serviceOf = (side: DiffSide, other: DiffSide): DiffSide =>
		side.declared === false && other.declared !== false
			? {
					...side,
					manifest: {
						...side.manifest,
						service: { ...other.manifest.service },
					},
				}
			: side;
	const one = serviceOf(a, b);
	const two = serviceOf(b, a);
	return {
		version: 1,
		a: one,
		b: two,
		differences: diffManifests(one.manifest, two.manifest),
		...(one.check !== undefined && two.check !== undefined
			? { sightingDifferences: diffReadings(one.check, two.check) }
			: {}),
	};
}
