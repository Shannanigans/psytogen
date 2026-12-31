import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { packedManifest } from "@psytogen/mapper";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PACKAGES = join(ROOT, "packages");
const COMMAND_LINE = "@psytogen/cli";
const NPM = "https://registry.npmjs.org/";
const USAGE =
	"publish: usage: node scripts/publish.mjs <directory> [--dry-run] [--registry <url>]";
const RELEASED = /^\d+\.\d+\.\d+$/;
const ANSWER_MS = 30_000;

function end(code, line) {
	process.stderr.write(`${line}\n`);
	process.exit(code);
}

function typed() {
	try {
		const { values, positionals } = parseArgs({
			allowPositionals: true,
			options: {
				"dry-run": { type: "boolean", default: false },
				registry: { type: "string", default: NPM },
			},
		});
		const [directory, ...more] = positionals;
		if (directory === undefined || more.length > 0) return undefined;
		return {
			directory,
			dry: values["dry-run"],
			registry: new URL(values.registry.replace(/\/*$/, "/")).href,
		};
	} catch {
		return undefined;
	}
}

const asked = typed();
if (asked === undefined) end(2, USAGE);
const { directory, dry, registry } = asked;
if (!existsSync(directory) || !statSync(directory).isDirectory())
	end(
		2,
		`publish: ${directory} is no directory; pnpm release <version> packs one`,
	);

const expected = readdirSync(PACKAGES)
	.filter((name) => existsSync(join(PACKAGES, name, "package.json")))
	.map((name) => `psytogen-${name}.tgz`)
	.sort();
const held = readdirSync(directory).sort();
if (held.join() !== expected.join())
	end(
		2,
		`publish: ${directory} is not one release: it holds ${held.join(", ") || "nothing"}, not ${expected.join(", ")}`,
	);

const release = expected.map((file) => {
	const path = resolve(directory, file);
	const manifest = packedManifest(path);
	if (manifest === undefined)
		end(2, `publish: ${file} holds no package.json that is read`);
	return {
		file,
		path,
		manifest,
		name: manifest.name,
		integrity: `sha512-${createHash("sha512").update(readFileSync(path)).digest("base64")}`,
	};
});
const [{ manifest: first }] = release;
const { version, psytogenBuild: build } = first;
if (!RELEASED.test(version))
	end(2, `publish: ${version} is no version to publish, MAJOR.MINOR.PATCH`);
for (const { file, manifest } of release)
	if (
		manifest.version !== version ||
		manifest.psytogenBuild !== build ||
		typeof build !== "string"
	)
		end(2, `publish: ${file} is not of the build of ${release[0].file}`);
for (const { file, name, manifest } of release)
	if (
		file !== `${name.replace("@psytogen/", "psytogen-")}.tgz` ||
		manifest.private !== undefined ||
		JSON.stringify(manifest.publishConfig) !== '{"access":"public"}'
	)
		end(2, `publish: ${file} is no public package that pnpm release packs`);

function inOrder(packages) {
	const left = [...packages];
	const ordered = [];
	while (left.length > 0) {
		const at = left.findIndex(
			({ name, manifest }) =>
				(name !== COMMAND_LINE || left.length === 1) &&
				Object.keys(manifest.dependencies ?? {}).every(
					(needed) => !left.some((other) => other.name === needed),
				),
		);
		if (at === -1)
			end(2, "publish: the packages depend on each other in a ring");
		ordered.push(...left.splice(at, 1));
	}
	return ordered;
}

async function published(name) {
	let answer;
	try {
		answer = await fetch(`${registry}${name.replace("/", "%2f")}`, {
			signal: AbortSignal.timeout(ANSWER_MS),
		});
		if (answer.status === 404) return undefined;
		if (answer.ok) return (await answer.json()).versions?.[version]?.dist;
	} catch (error) {
		end(
			1,
			`publish: ${registry} did not say what it holds of ${name}: ${error}`,
		);
	}
	return end(
		1,
		`publish: ${registry} answered ${answer.status} when asked for ${name}`,
	);
}

async function isThere(one) {
	const dist = await published(one.name);
	if (dist === undefined) return false;
	if (dist.integrity === one.integrity) return true;
	return end(
		1,
		`publish: ${one.name} ${version} at ${registry} is not this release's: ${dist.integrity}, not ${one.integrity}; a published version is never replaced, so release another`,
	);
}

const ordered = inOrder(release);
process.stdout.write(
	`${version}, build ${build.slice(0, 12)}, to ${registry}\n`,
);
const missing = [];
for (const one of ordered)
	if (await isThere(one))
		process.stdout.write(`${one.name}: there already, the same bytes\n`);
	else missing.push(one);

for (const one of missing) {
	process.stdout.write(`${one.name}: ${dry ? "a dry run" : "publishing"}\n`);
	const ran = spawnSync(
		"pnpm",
		[
			"publish",
			one.path,
			...["--registry", registry, `--@psytogen:registry=${registry}`],
			"--no-git-checks",
			...(dry ? ["--dry-run"] : []),
		],
		{ stdio: "inherit" },
	);
	if (ran.status !== 0)
		end(
			1,
			`publish: stopped at ${one.name}; run the same command again to go on from it. Where the registry said that it holds this version, it is not shown yet: wait some minutes first`,
		);
}
