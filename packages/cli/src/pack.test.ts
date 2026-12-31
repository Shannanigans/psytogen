import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { RELEASE_FILES } from "./generate.js";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(REPO, "scripts", "pack.mjs");
const VERSION = "9.9.9";
const USAGE = "pack: usage: node scripts/pack.mjs <version> [<directory>]";

const TARBALLS = readdirSync(join(REPO, "packages"))
	.filter((dir) => existsSync(join(REPO, "packages", dir, "package.json")))
	.sort()
	.map((dir) => `psytogen-${dir}.tgz`);

const TERMS = ["LICENSE", "GENERATED-FILES.md"];

const DEPENDENCIES = [
	"dependencies",
	"peerDependencies",
	"optionalDependencies",
] as const;

type Manifest = {
	name?: string;
	version?: string;
	private?: boolean;
	publishConfig?: { access?: string };
	license?: string;
	description?: string;
	homepage?: string;
	repository?: { url?: string; directory?: string };
	devDependencies?: Record<string, string>;
	psytogenBuild?: string;
} & Partial<Record<(typeof DEPENDENCIES)[number], Record<string, string>>>;

const made: string[] = [];
function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-pack-"));
	made.push(dir);
	return dir;
}

function pack(args: readonly string[], cwd: string, script = SCRIPT) {
	const result = spawnSync(process.execPath, [script, ...args], {
		cwd,
		encoding: "utf8",
	});
	return {
		status: result.status,
		stdout: result.stdout,
		stderr: result.stderr,
	};
}

function tar(...args: string[]): string {
	const result = spawnSync("tar", args, {
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	expect(result.status, `tar ${args.join(" ")}: ${result.stderr}`).toBe(0);
	return result.stdout;
}

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

const listed = (tarball: string) => lines(tar("-tzf", tarball));

const manifestOf = (tarball: string): Manifest =>
	JSON.parse(tar("-xzOf", tarball, "package/package.json"));

function filesUnder(dir: string, base: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) filesUnder(path, base, out);
		else out.push(relative(base, path).split(sep).join("/"));
	}
	return out;
}

function fakeRepository(
	packages: Record<string, { manifest: object; files: string[] }>,
): string {
	const root = scratch();
	mkdirSync(join(root, "scripts"));
	writeFileSync(join(root, "scripts", "pack.mjs"), readFileSync(SCRIPT));
	for (const path of TERMS) writeFileSync(join(root, path), "terms\n");
	for (const [name, { manifest, files }] of Object.entries(packages)) {
		const dir = join(root, "packages", name);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
		writeFileSync(join(dir, "README.md"), `# ${name}\n`);
		for (const file of files) {
			mkdirSync(join(dir, file, ".."), { recursive: true });
			writeFileSync(join(dir, file), "export {};\n");
		}
	}
	return root;
}

describe("scripts/pack.mjs, which pnpm release runs", () => {
	let release = "";
	let run: ReturnType<typeof pack> = { status: null, stdout: "", stderr: "" };
	const at = (file: string) => join(release, file);

	beforeAll(() => {
		release = join(scratch(), "release");
		run = pack([VERSION, release], tmpdir());
	});

	afterAll(() => {
		for (const dir of made.splice(0))
			rmSync(dir, { recursive: true, force: true });
	});

	test("it writes a tarball for each package and no other file, printing each one's path, then packed, their count, the version and the directory, exit 0", () => {
		expect(run.stderr).toBe("");
		expect(run.status).toBe(0);
		expect(readdirSync(release).sort()).toEqual(TARBALLS);
		expect(run.stdout).toBe(
			[
				...TARBALLS.map((file) => join(release, file)),
				`packed ${TARBALLS.length} · ${VERSION} · ${release}`,
				"",
			].join("\n"),
		);
	});

	test("each tarball's package.json: its name, then the version, no private, public access, no devDependencies, and each dependency on another of Psytogen's packages that exact version", () => {
		for (const file of TARBALLS) {
			const manifest = manifestOf(at(file));
			const source = JSON.parse(
				readFileSync(
					join(
						REPO,
						"packages",
						file.slice("psytogen-".length, -4),
						"package.json",
					),
					"utf8",
				),
			) as Manifest;
			expect(Object.keys(manifest).slice(0, 2), file).toEqual([
				"name",
				"version",
			]);
			expect(manifest.name, file).toBe(source.name);
			expect(manifest.version, file).toBe(VERSION);
			expect(source.private, file).toBe(true);
			expect(manifest.private, file).toBeUndefined();
			expect(manifest.publishConfig, file).toEqual({ access: "public" });
			expect(manifest.devDependencies, file).toBeUndefined();
			for (const field of DEPENDENCIES) {
				for (const [name, specifier] of Object.entries(manifest[field] ?? {})) {
					expect(specifier, `${file}: ${name}`).not.toContain("workspace:");
					if (name.startsWith("@psytogen/"))
						expect(specifier, `${file}: ${name}`).toBe(VERSION);
				}
			}
		}
	});

	test("each tarball holds the repository's LICENSE and GENERATED-FILES.md, and its package.json that licence's id, a description of its own, the homepage and where in the repository it is", () => {
		const licence = readFileSync(join(REPO, "LICENSE"), "utf8");
		const id = /^## Abbreviation\n\n(\S+)$/m.exec(licence)?.[1];
		expect(id).toBeDefined();
		const described = new Set<string | undefined>();
		for (const file of TARBALLS) {
			for (const path of TERMS)
				expect(tar("-xzOf", at(file), `package/${path}`), file).toBe(
					readFileSync(join(REPO, path), "utf8"),
				);
			const manifest = manifestOf(at(file));
			expect(manifest.license, file).toBe(id);
			expect(manifest.description, file).toMatch(/\S/);
			described.add(manifest.description);
			expect(manifest.homepage, file).toBe("https://psytogen.com");
			expect(manifest.repository, file).toEqual({
				type: "git",
				url: "git+https://github.com/Shannanigans/psytogen.git",
				directory: `packages/${file.slice("psytogen-".length, -4)}`,
			});
		}
		expect(described.size).toBe(TARBALLS.length);
	});

	test("each tarball holds its package's README.md, which opens with the package's name, says how a project gets Psytogen in the root README.md's own line at the version packed, names the licence, and links the repository and the site and nothing a page outside the repository cannot reach", () => {
		const start = /^pnpm dlx @psytogen\/cli@.+$/m.exec(
			readFileSync(join(REPO, "README.md"), "utf8"),
		)?.[0];
		expect(start).toBeDefined();
		const packedAt = (text = "") =>
			text.replace(/(@psytogen\/cli@)\S+/, `$1${VERSION}`);
		for (const file of TARBALLS) {
			const readme = tar("-xzOf", at(file), "package/README.md");
			const directory = file.slice("psytogen-".length, -4);
			const manifest = manifestOf(at(file));
			const source = readFileSync(
				join(REPO, "packages", directory, "README.md"),
				"utf8",
			);
			expect(source.split("\n"), file).toContain(start);
			expect(readme, file).toBe(packedAt(source));
			expect(readme.split("\n")[0], file).toBe(`# ${manifest.name}`);
			expect(readme.split("\n"), file).toContain(packedAt(start));
			expect(readme, file).toContain(`\`${manifest.license}\``);
			const links = [...readme.matchAll(/\]\(([^)]+)\)/g)].map(
				([, link]) => link,
			);
			expect(links, file).toContain("https://github.com/Shannanigans/psytogen");
			expect(links, file).toContain(manifest.homepage);
			for (const link of links) expect(link, file).toMatch(/^https:\/\//);
		}
	});

	test("the generator's tarball holds every file under packages/generator/templates, its two .gitignores among them", () => {
		const templates = join(REPO, "packages", "generator", "templates");
		const onDisk = filesUnder(templates, templates)
			.map((path) => `package/templates/${path}`)
			.sort();
		const inTarball = listed(at("psytogen-generator.tgz"))
			.filter((path) => path.startsWith("package/templates/"))
			.sort();
		expect(inTarball).toEqual(onDisk);
		expect(inTarball).toContain("package/templates/project/.gitignore");
		expect(inTarball).toContain(
			"package/templates/clients/ssr/client/.gitignore",
		);
	});

	test("no tarball holds a compiled test or fixture, the command line's holds its dist, every file of its reference, the two files of terms, README.md and package.json alone, and every entry is a file owned by uid and gid 0", () => {
		for (const file of TARBALLS) {
			const paths = listed(at(file));
			expect(paths, file).toContain("package/package.json");
			for (const path of paths) {
				expect(path, file).not.toMatch(/^package\/dist\/.*\.test\.(js|d\.ts)$/);
				expect(path, file).not.toMatch(/^package\/dist\/fixtures\//);
				expect(path, file).not.toMatch(/\/$/);
			}
			// BSD's `tar` lists `mode links owner group`, GNU's `mode owner/group`.
			const verbose = lines(tar("-tvzf", at(file)));
			expect(verbose, file).toHaveLength(paths.length);
			for (const line of verbose) {
				const [mode = "", second = "", third = "", fourth = ""] =
					line.split(/\s+/);
				const [owner, group] = second.includes("/")
					? second.split("/")
					: [third, fourth];
				expect(mode, line).toMatch(/^-/);
				expect([owner, group], line).toEqual(["0", "0"]);
			}
		}
		const cli = listed(at("psytogen-cli.tgz"));
		for (const path of cli)
			expect(
				path === "package/package.json" ||
					path === "package/README.md" ||
					TERMS.includes(path.slice("package/".length)) ||
					path.startsWith("package/dist/") ||
					path.startsWith("package/reference/"),
				path,
			).toBe(true);
		const reference = join(REPO, "packages", "cli", "reference");
		expect(
			cli.filter((path) => path.startsWith("package/reference/")).sort(),
		).toEqual(
			filesUnder(reference, reference)
				.map((path) => `package/reference/${path}`)
				.sort(),
		);
	});

	test("the observatory's tarball holds its built page, index.html and every file beside it, the packed index.html holds no script without a src and no style element, and the entry script of each of its two pages opens with the notices of the packages built into it", () => {
		const page = join(REPO, "packages", "observatory", "dist", "page");
		const onDisk = filesUnder(page, page)
			.map((path) => `package/dist/page/${path}`)
			.sort();
		const inTarball = listed(at("psytogen-observatory.tgz"))
			.filter((path) => path.startsWith("package/dist/page/"))
			.sort();
		expect(inTarball).toEqual(onDisk);
		expect(inTarball).toContain("package/dist/page/index.html");
		expect(inTarball.length).toBeGreaterThan(1);
		const index = tar(
			"-xzOf",
			at("psytogen-observatory.tgz"),
			"package/dist/page/index.html",
		);
		expect(
			[...index.matchAll(/<script\b[^>]*>/g)].filter(
				(tag) => !/\ssrc="/.test(tag[0]),
			),
		).toEqual([]);
		expect(index).not.toMatch(/<style\b/);
		const entry = /<script\b[^>]*\ssrc="\/([^"]+)"/.exec(index)?.[1];
		for (const script of [`page/${entry}`, "one-file/written.js"])
			expect(
				/^\/\*![\s\S]*?\*\//.exec(
					tar(
						"-xzOf",
						at("psytogen-observatory.tgz"),
						`package/dist/${script}`,
					),
				)?.[0],
				script,
			).toMatch(/^## react-dom - [\s\S]*Copyright \(c\) Meta/m);
	});

	test("the flow package's tarball names @effect/platform-node-shared at the version its effect and @effect/platform-node are pinned to", () => {
		const dependencies = manifestOf(at("psytogen-flow.tgz")).dependencies ?? {};
		const effect = dependencies.effect;
		expect(effect).toMatch(/^\d+\.\d+\.\d+$/);
		expect(dependencies["@effect/platform-node"]).toBe(effect);
		expect(dependencies["@effect/platform-node-shared"]).toBe(effect);
	});

	test("it refuses, one line on stderr and exit 2, writing nothing: no version or a malformed one, a directory holding anything, a package with no files, a files entry that is not there, a package with no README.md", () => {
		const refused = (
			result: ReturnType<typeof pack>,
			line: string,
			label: string,
		) => {
			expect([result.status, result.stderr, result.stdout], label).toEqual([
				2,
				`${line}\n`,
				"",
			]);
		};
		const cwd = scratch();
		const target = join(cwd, "out");
		const releases = join(REPO, "releases");
		const releasesNow = () =>
			existsSync(releases) ? readdirSync(releases).sort() : null;
		const releasesBefore = releasesNow();

		refused(pack([], cwd), USAGE, "no version");
		expect(releasesNow()).toEqual(releasesBefore);
		for (const args of [
			["9.9", "out"],
			["v9.9.9", "out"],
			["09.9.9", "out"],
			["9.9.9-", "out"],
			[VERSION, "out", "more"],
		])
			refused(pack(args, cwd), USAGE, args.join(" "));
		expect(existsSync(target)).toBe(false);

		mkdirSync(target);
		writeFileSync(join(target, "kept"), "as it was\n");
		refused(
			pack([VERSION, "out"], cwd),
			"pack: out holds a release already; a version is packed once",
			"a directory holding a file",
		);
		expect(readdirSync(target)).toEqual(["kept"]);
		expect(readFileSync(join(target, "kept"), "utf8")).toBe("as it was\n");
		rmSync(target, { recursive: true });

		const files = ["dist"];
		const noFiles = fakeRepository({
			a: { manifest: { name: "@psytogen/a", files }, files: ["dist/a.js"] },
			b: { manifest: { name: "@psytogen/b" }, files: ["dist/b.js"] },
		});
		refused(
			pack([VERSION, target], cwd, join(noFiles, "scripts", "pack.mjs")),
			"pack: packages/b/package.json has no files",
			"a package with no files",
		);
		expect(existsSync(target)).toBe(false);
		const notThere = fakeRepository({
			a: { manifest: { name: "@psytogen/a", files }, files: ["dist/a.js"] },
			b: { manifest: { name: "@psytogen/b", files }, files: [] },
		});
		refused(
			pack([VERSION, target], cwd, join(notThere, "scripts", "pack.mjs")),
			"pack: packages/b/dist is not there; run pnpm typecheck",
			"a files entry that is not there",
		);
		expect(existsSync(target)).toBe(false);
		const noReadme = fakeRepository({
			a: { manifest: { name: "@psytogen/a", files }, files: ["dist/a.js"] },
		});
		rmSync(join(noReadme, "packages", "a", "README.md"));
		refused(
			pack([VERSION, target], cwd, join(noReadme, "scripts", "pack.mjs")),
			"pack: packages/a/README.md is not there",
			"a package with no README.md",
		);
		expect(existsSync(target)).toBe(false);
	});

	test("the root's release script deletes every package's build, builds anew, then runs it", () => {
		const root = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
		expect(root.scripts.release).toBe(
			"rm -rf packages/*/dist packages/*/*.tsbuildinfo && pnpm typecheck && node scripts/pack.mjs",
		);
	});

	test("the tarballs it packs are those psytogen new copies and those the generated workspace overrides, each package by its name", () => {
		expect(readdirSync(release).sort()).toEqual([...RELEASE_FILES]);
		const workspace = readFileSync(
			join(REPO, "packages/generator/templates/project/pnpm-workspace.yaml"),
			"utf8",
		).split("\n");
		const from = workspace.indexOf("overrides:");
		expect(from).toBeGreaterThan(-1);
		const overrides = workspace
			.slice(from + 1)
			.filter((line) => line.startsWith("  '@psytogen/"));
		expect(overrides).toEqual(
			RELEASE_FILES.map((file) => {
				const directory = file.slice("psytogen-".length, -".tgz".length);
				const { name } = JSON.parse(
					readFileSync(
						join(REPO, "packages", directory, "package.json"),
						"utf8",
					),
				) as { name: string };
				return `  '${name}': {{cli}}`;
			}),
		);
	});

	test("each tarball's package.json names one build, the same in every tarball and in a second pack; a byte changed in one package, or another version, is another build in every tarball", () => {
		const builds = TARBALLS.map((file) => manifestOf(at(file)).psytogenBuild);
		expect(builds[0]).toMatch(/^[0-9a-f]{64}$/);
		expect(new Set(builds).size).toBe(1);

		const fake = fakeRepository({
			one: { manifest: { name: "one", files: ["dist"] }, files: ["dist/a.js"] },
			two: { manifest: { name: "two", files: ["dist"] }, files: ["dist/b.js"] },
		});
		const script = join(fake, "scripts", "pack.mjs");
		const packedBuilds = (version: string): (string | undefined)[] => {
			const target = join(scratch(), "release");
			const result = pack([version, target], fake, script);
			expect(result.status, result.stderr).toBe(0);
			return ["psytogen-one.tgz", "psytogen-two.tgz"].map(
				(file) => manifestOf(join(target, file)).psytogenBuild,
			);
		};
		const first = packedBuilds("1.0.0");
		expect(first[0]).toMatch(/^[0-9a-f]{64}$/);
		expect(first[1]).toBe(first[0]);
		expect(packedBuilds("1.0.0")).toEqual(first);
		const another = packedBuilds("1.0.1");
		expect(another[1]).toBe(another[0]);
		expect(another[0]).not.toBe(first[0]);
		writeFileSync(
			join(fake, "packages", "two", "dist", "b.js"),
			"export {};\n\n",
		);
		const changed = packedBuilds("1.0.0");
		expect(changed[1]).toBe(changed[0]);
		expect(changed[0]).not.toBe(first[0]);
	});

	test("two packs of one build are byte-equal", () => {
		const again = join(scratch(), "again");
		const second = pack([VERSION, again], tmpdir());
		expect(second.status, second.stderr).toBe(0);
		for (const file of TARBALLS)
			expect(
				readFileSync(join(again, file)).equals(readFileSync(at(file))),
				file,
			).toBe(true);
	});
});
