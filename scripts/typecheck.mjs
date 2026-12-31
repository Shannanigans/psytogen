import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PACKAGE = join(ROOT, "packages", "observatory");
const BUILT = join(PACKAGE, "node_modules", ".cache", "page.json");
const CONFIGURATION = [
	"index.html",
	"written.html",
	"package.json",
	"tsconfig.json",
	"tsconfig.model.json",
	"vite.config.ts",
];
const TEST = /\.test\.tsx?$/;
const NODE_ONLY = [
	"model.ts",
	"map.ts",
	"layout.ts",
	"route.ts",
	"layout-problems.ts",
	"reads.ts",
	"module.ts",
];
const OUTPUT = /^(.*?)(?:\.d\.ts|\.js)(?:\.map)?$/;

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const tsc = spawnSync(
	join(ROOT, "node_modules", ".bin", "tsc"),
	["-b", ...args],
	{ stdio: "inherit" },
);
if (tsc.status !== 0) process.exit(tsc.status ?? 1);

const frame = await import(
	pathToFileURL(join(PACKAGE, "dist", "frame.js")).href
);
const written = await import(
	pathToFileURL(join(PACKAGE, "dist", "written.js")).href
);
const PAGE = join(PACKAGE, frame.PAGE);
const WRITTEN = join(PACKAGE, written.WRITTEN_PAGE);
const built = () => digest([...filesUnder(PAGE), ...filesUnder(WRITTEN)]);

const shown = (path) => relative(ROOT, path).split(sep).join("/");

function filesUnder(directory) {
	if (!existsSync(directory)) return [];
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? filesUnder(path) : [path];
	});
}

function deleteOutputsWithoutSource() {
	const packages = join(ROOT, "packages");
	for (const name of readdirSync(packages)) {
		const at = join(packages, name);
		if (!existsSync(join(at, "package.json"))) continue;
		for (const file of filesUnder(join(at, "dist"))) {
			if ([PAGE, WRITTEN].some((page) => file.startsWith(page + sep))) continue;
			const stem = relative(join(at, "dist"), file).match(OUTPUT)?.[1];
			if (stem === undefined) continue;
			const source = join(at, "src", stem);
			if (!existsSync(`${source}.ts`) && !existsSync(`${source}.tsx`))
				rmSync(file);
		}
	}
}

function digest(files) {
	const hash = createHash("sha256");
	for (const file of files.map(shown).sort()) {
		const bytes = readFileSync(join(ROOT, file));
		hash.update(`${file}\0${bytes.length}\0`);
		hash.update(bytes);
	}
	return hash.digest("hex");
}

const inputs = () =>
	digest([
		...CONFIGURATION.map((file) => join(PACKAGE, file)),
		...filesUnder(join(PACKAGE, "src")).filter(
			(file) =>
				!TEST.test(file) &&
				!NODE_ONLY.some((name) => file === join(PACKAGE, "src", name)),
		),
		...filesUnder(join(ROOT, "packages", "mapper", "dist")),
		join(ROOT, "packages", "flow", "dist", "separators.js"),
		join(ROOT, "tsconfig.base.json"),
		join(ROOT, "pnpm-lock.yaml"),
		fileURLToPath(import.meta.url),
	]);

function recorded() {
	try {
		return JSON.parse(readFileSync(BUILT, "utf8")) ?? {};
	} catch {
		return {};
	}
}

deleteOutputsWithoutSource();
const now = { inputs: inputs(), page: built() };
const last = recorded();
const why =
	typeof last.inputs !== "string"
		? "it was never built here"
		: last.inputs !== now.inputs
			? "its inputs changed"
			: last.page !== now.page
				? "its files changed"
				: undefined;
if (why === undefined) {
	if (verbose) process.stdout.write(`the page ${shown(PAGE)} is up to date\n`);
	process.exit(0);
}
if (verbose) process.stdout.write(`building the page ${shown(PAGE)}: ${why}\n`);
const { build } = await import(
	pathToFileURL(createRequire(join(PACKAGE, "package.json")).resolve("vite"))
		.href
);
try {
	await build({ root: PACKAGE, logLevel: "warn" });
	await build({ root: PACKAGE, logLevel: "warn", mode: "written" });
} catch (error) {
	process.stderr.write(
		`the page was not built: ${error instanceof Error ? error.message : String(error)}\n`,
	);
	process.exit(1);
}
mkdirSync(dirname(BUILT), { recursive: true });
writeFileSync(
	BUILT,
	`${JSON.stringify({ inputs: now.inputs, page: built() })}\n`,
);
