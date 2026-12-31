import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { VENDOR } from "./layout.js";
import type { UnreadText } from "./readers/prisma.js";
import { listFiles } from "./readers/syntax.js";

export function tarballFiles(file: string): Map<string, Buffer> | undefined {
	let tar: Buffer;
	try {
		tar = gunzipSync(readFileSync(file));
	} catch {
		return undefined;
	}
	const field = (at: number, length: number) =>
		tar.toString("utf8", at, at + length).split("\0", 1)[0] ?? "";
	const files = new Map<string, Buffer>();
	let at = 0;
	while (at + 512 <= tar.length && tar[at] !== 0) {
		const octal = field(at + 124, 12).trim();
		if (field(at + 257, 5) !== "ustar" || !/^[0-7]+$/.test(octal))
			return undefined;
		const size = Number.parseInt(octal, 8);
		const start = at + 512;
		if (start + size > tar.length) return undefined;
		const prefix = field(at + 345, 155);
		const name = field(at, 100);
		const path = prefix === "" ? name : `${prefix}/${name}`;
		const type = field(at + 156, 1);
		if ((type === "0" || type === "") && path.startsWith("package/"))
			files.set(
				path.slice("package/".length),
				tar.subarray(start, start + size),
			);
		at = start + Math.ceil(size / 512) * 512;
	}
	return at + 512 <= tar.length ? files : undefined;
}

export function packedManifest(
	file: string,
): Record<string, unknown> | undefined {
	const bytes = tarballFiles(file)?.get("package.json");
	if (bytes === undefined) return undefined;
	try {
		const json: unknown = JSON.parse(bytes.toString("utf8"));
		return typeof json === "object" && json !== null
			? (json as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

export function releaseOf(manifest: {
	readonly version: string;
	readonly psytogenBuild?: unknown;
}): string {
	const build = manifest.psytogenBuild;
	return typeof build === "string"
		? `${manifest.version}+${build.slice(0, 12)}`
		: manifest.version;
}

const OVERRIDE =
	/^ +(['"]?)(@psytogen\/[a-z-]+)\1: *(['"]?)([^\s'"#]+)\3 *(?: #.*)?$/;
const EXACT = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;
const TARBALL = `file:${VENDOR}/`;

function overrides(root: string): [name: string, from: string][] {
	const file = join(root, "pnpm-workspace.yaml");
	if (!existsSync(file)) return [];
	const lines = readFileSync(file, "utf8").split(/\r?\n/);
	const at = lines.indexOf("overrides:") + 1;
	if (at === 0) return [];
	const length = lines.slice(at).findIndex((line) => /^[^\s#]/.test(line));
	return lines
		.slice(at, length === -1 ? undefined : at + length)
		.flatMap((line) => {
			const [, , name, , from] = OVERRIDE.exec(line) ?? [];
			return name === undefined || from === undefined ? [] : [[name, from]];
		});
}

export function holdsTarballs(root: string): boolean {
	return overrides(root).some(([, from]) => from.startsWith(TARBALL));
}

export function readPsytogenPackages(root: string): {
	packages?: Record<string, string>;
	unread: UnreadText[];
} {
	const packages: Record<string, string> = {};
	const unread: UnreadText[] = [];
	const held = new Set(listFiles(root, VENDOR, ["*.tgz"]));
	for (const [overridden, from] of overrides(root)) {
		if (EXACT.test(from)) packages[overridden] = from;
		if (!from.startsWith(TARBALL)) continue;
		const file = from.slice("file:".length);
		const { name, version, psytogenBuild } =
			(held.has(file) ? packedManifest(join(root, file)) : undefined) ?? {};
		if (name === overridden && typeof version === "string")
			packages[overridden] = releaseOf({ version, psytogenBuild });
		else
			unread.push({
				file,
				text: `${overridden} is not read from this tarball, so its version is not on the map; put the release's own file back`,
			});
	}
	return Object.keys(packages).length === 0 ? { unread } : { packages, unread };
}
