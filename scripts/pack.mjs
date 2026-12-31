import { createHash } from "node:crypto";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PACKAGES = join(ROOT, "packages");
const USAGE = "pack: usage: node scripts/pack.mjs <version> [<directory>]";
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
const COMPILED_TEST = /^dist\/(?:.*\.(test|support)\.(js|d\.ts)|fixtures\/.*)$/;
const COMMAND_LINE = /@psytogen\/cli@\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?/g;
const MTIME = 499162500;
const DEPENDENCIES = [
	"dependencies",
	"peerDependencies",
	"optionalDependencies",
];

function refuse(line) {
	process.stderr.write(`${line}\n`);
	process.exit(2);
}

function fail(line) {
	process.stderr.write(`${line}\n`);
	process.exit(1);
}

const [version, given, ...extra] = process.argv.slice(2);
if (version === undefined || !VERSION.test(version) || extra.length > 0)
	refuse(USAGE);
const directory =
	given === undefined ? join(ROOT, "releases", version) : resolve(given);
const shown = given ?? join("releases", version);

if (
	existsSync(directory) &&
	statSync(directory).isDirectory() &&
	readdirSync(directory).length > 0
)
	refuse(`pack: ${shown} holds a release already; a version is packed once`);

const plans = readdirSync(PACKAGES, { withFileTypes: true })
	.filter(
		(entry) =>
			entry.isDirectory() &&
			existsSync(join(PACKAGES, entry.name, "package.json")),
	)
	.map((entry) => entry.name)
	.sort()
	.map((name) => {
		const from = join(PACKAGES, name);
		const manifest = JSON.parse(
			readFileSync(join(from, "package.json"), "utf8"),
		);
		if (!Array.isArray(manifest.files) || manifest.files.length === 0)
			refuse(`pack: packages/${name}/package.json has no files`);
		for (const listed of manifest.files)
			if (!existsSync(join(from, listed)))
				refuse(
					`pack: packages/${name}/${listed} is not there; run pnpm typecheck`,
				);
		if (!existsSync(join(from, "README.md")))
			refuse(`pack: packages/${name}/README.md is not there`);
		return { name, from, manifest };
	});

function filesAt(name, from, at, out) {
	const path = relative(from, at).split(sep).join("/");
	const stat = lstatSync(at);
	if (stat.isDirectory())
		for (const child of readdirSync(at))
			filesAt(name, from, join(at, child), out);
	else if (stat.isFile()) out.push(path);
	else fail(`pack: packages/${name}/${path} is neither a file nor a directory`);
}

function packedManifest(manifest, build) {
	const packed = {};
	for (const [key, value] of Object.entries(manifest)) {
		if (key === "devDependencies" || key === "private") continue;
		packed[key] = key === "version" ? version : value;
		if (key === "name" && !Object.hasOwn(manifest, "version"))
			packed.version = version;
	}
	if (!Object.hasOwn(packed, "version")) packed.version = version;
	for (const field of DEPENDENCIES) {
		if (packed[field] === undefined) continue;
		packed[field] = Object.fromEntries(
			Object.entries(packed[field]).map(([dependency, specifier]) => [
				dependency,
				specifier.startsWith("workspace:") ? version : specifier,
			]),
		);
	}
	packed.publishConfig = { access: "public" };
	if (build !== undefined) packed.psytogenBuild = build;
	return `${JSON.stringify(packed, null, "\t")}\n`;
}

function put(block, offset, length, text) {
	block.write(text, offset, length, "utf8");
}

function putOctal(block, offset, length, value) {
	put(
		block,
		offset,
		length,
		`${value.toString(8).padStart(length - 1, "0")}\0`,
	);
}

function split(path) {
	if (Buffer.byteLength(path) <= 100) return { prefix: "", name: path };
	for (let at = path.indexOf("/"); at !== -1; at = path.indexOf("/", at + 1)) {
		const prefix = path.slice(0, at);
		if (Buffer.byteLength(prefix) > 155) return undefined;
		const name = path.slice(at + 1);
		if (Buffer.byteLength(name) <= 100) return { prefix, name };
	}
	return undefined;
}

function entry(name, path, bytes) {
	const parts = split(`package/${path}`);
	if (parts === undefined)
		fail(`pack: packages/${name}/${path} is too long for a tar header`);
	const header = Buffer.alloc(512);
	put(header, 0, 100, parts.name);
	putOctal(header, 100, 8, 0o644);
	putOctal(header, 108, 8, 0);
	putOctal(header, 116, 8, 0);
	putOctal(header, 124, 12, bytes.length);
	putOctal(header, 136, 12, MTIME);
	header.fill(" ", 148, 156);
	put(header, 156, 1, "0");
	put(header, 257, 6, "ustar\0");
	put(header, 263, 2, "00");
	put(header, 345, 155, parts.prefix);
	let sum = 0;
	for (const byte of header) sum += byte;
	put(header, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
	return [header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)];
}

const terms = ["LICENSE", "GENERATED-FILES.md"].map((path) => [
	path,
	readFileSync(join(ROOT, path)),
]);

const contents = plans.map(({ name, from, manifest }) => {
	const paths = [];
	for (const listed of manifest.files)
		filesAt(name, from, join(from, listed), paths);
	const files = new Map();
	for (const path of paths)
		if (!COMPILED_TEST.test(path))
			files.set(path, readFileSync(join(from, path)));
	for (const [path, bytes] of terms) files.set(path, bytes);
	files.set(
		"README.md",
		Buffer.from(
			readFileSync(join(from, "README.md"), "utf8").replaceAll(
				COMMAND_LINE,
				`@psytogen/cli@${version}`,
			),
		),
	);
	files.set("package.json", Buffer.from(packedManifest(manifest)));
	return { name, manifest, files };
});

const hash = createHash("sha256");
for (const { name, files } of contents)
	for (const path of [...files.keys()].sort()) {
		const bytes = files.get(path);
		hash.update(`${name}\0${path}\0${bytes.length}\0`);
		hash.update(bytes);
	}
const build = hash.digest("hex");

const tarballs = contents.map(({ name, manifest, files }) => {
	files.set("package.json", Buffer.from(packedManifest(manifest, build)));
	const blocks = [];
	for (const path of [...files.keys()].sort())
		blocks.push(...entry(name, path, files.get(path)));
	blocks.push(Buffer.alloc(1024));
	return {
		file: `psytogen-${name}.tgz`,
		bytes: gzipSync(Buffer.concat(blocks), { level: 9 }),
	};
});

try {
	mkdirSync(directory, { recursive: true });
	for (const { file, bytes } of tarballs) {
		writeFileSync(join(directory, file), bytes);
		process.stdout.write(`${join(shown, file)}\n`);
	}
} catch (error) {
	fail(`pack: ${error instanceof Error ? error.message : String(error)}`);
}
process.stdout.write(`packed ${tarballs.length} · ${version} · ${shown}\n`);
