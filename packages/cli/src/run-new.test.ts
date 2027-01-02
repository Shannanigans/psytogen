import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, test, vi } from "vitest";
import { RECIPE } from "./recipe.js";
import { run } from "./run.js";
import {
	oneLine,
	psytogenIn,
	REPO,
	releaseDirectory,
	tally,
	VENDOR,
} from "./run.support.js";

vi.setConfig({ testTimeout: 30_000 });

describe("psytogen new", () => {
	const GENERATOR = join(REPO, "packages/generator/fixtures/new");
	const expected = (file: string) =>
		readFileSync(join(GENERATOR, file), "utf8").trimEnd().split("\n");
	const withVendor = (files: readonly string[]) =>
		[...files, ...VENDOR].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	const WITH_AUTH = withVendor(expected("expected-files.txt"));
	const NO_AUTH = withVendor(expected("expected-files-no-auth.txt"));
	const firstRun = (files: readonly string[]) =>
		[...files, RECIPE].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	function filesUnder(dir: string): string[] {
		const out: string[] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push(path);
			}
		};
		walk(dir, "");
		return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	}

	function scratch(): string {
		return mkdtempSync(join(tmpdir(), "psytogen-new-"));
	}

	const next = (dir: string | undefined) =>
		[
			"next:",
			...(dir === undefined ? [] : [`  cd ${dir}`]),
			"  cp .env.example .env",
			"  docker compose up -d --wait  (the server on http://127.0.0.1:3000)",
			"or, the server on this machine (never both at once: they take the same ports):",
			"  cp .env.example .env",
			"  docker compose up -d --wait db",
			"  pnpm install",
			"  pnpm --filter ./backend db:deploy",
			"  pnpm dev",
			"",
		].join("\n");

	test("into --dir: exit 0, every file written and the next steps, cd the directory as given, exactly the hand-written list and the release's tarballs, Psytogen's packages named by the release's version", async () => {
		const cwd = scratch();
		try {
			const result = await psytogenIn(cwd, "new", "demo", "--dir", "out/demo");
			expect(result).toEqual({
				code: 0,
				stdout: `written ${firstRun(WITH_AUTH).length} · skipped 0\n${next("out/demo")}`,
				stderr: "",
			});
			const dir = join(cwd, "out/demo");
			expect(filesUnder(dir)).toEqual(firstRun(WITH_AUTH));
			const root = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
			expect(root.name).toBe("demo");
			expect(root.devDependencies["@psytogen/cli"]).toBe("0.0.0");
			const server = JSON.parse(
				readFileSync(join(dir, "backend/package.json"), "utf8"),
			);
			expect(server.name).toBe("@demo/backend");
			expect(server.dependencies["@psytogen/mapper"]).toBe("0.0.0");
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("new --client spa: the root's @psytogen/cli, the server's and the client's @psytogen/mapper and @psytogen/runtime name the release's version, and no file holds link: or a path of this machine; the six byte-equal to the release's; a second run skips the six, each byte as it was", async () => {
		const cwd = scratch();
		try {
			expect(
				(
					await psytogenIn(
						cwd,
						"new",
						"demo",
						"--client",
						"web",
						"--kind",
						"spa",
						"--base",
						"/",
					)
				).code,
			).toBe(0);
			const dir = join(cwd, "demo");
			const json = (path: string) =>
				JSON.parse(readFileSync(join(dir, path), "utf8"));
			expect(json("package.json").devDependencies["@psytogen/cli"]).toBe(
				"0.0.0",
			);
			for (const path of ["backend/package.json", "clients/web/package.json"])
				for (const name of ["mapper", "runtime"])
					expect(json(path).dependencies[`@psytogen/${name}`], path).toBe(
						"0.0.0",
					);
			for (const path of [
				"package.json",
				"backend/package.json",
				"clients/web/package.json",
				"pnpm-workspace.yaml",
			]) {
				const text = readFileSync(join(dir, path), "utf8");
				expect(text, path).not.toContain("link:");
				expect(text, path).not.toContain(REPO);
				expect(text, path).not.toContain(cwd);
			}
			const release = releaseDirectory();
			for (const path of VENDOR)
				expect(
					readFileSync(join(dir, path)).equals(
						readFileSync(join(release, path.slice("vendor/psytogen/".length))),
					),
					path,
				).toBe(true);
			const before = VENDOR.map((path) => readFileSync(join(dir, path)));
			const again = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(again.code).toBe(0);
			const skipped = again.stdout.split("\n").slice(1);
			for (const path of VENDOR) expect(skipped).toContain(`  ${path}`);
			expect(again.stdout.startsWith("written 0 · skipped ")).toBe(true);
			for (const [i, path] of VENDOR.entries())
				expect(
					readFileSync(join(dir, path)).equals(before[i] as Buffer),
					path,
				).toBe(true);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("with no --psytogen, from Psytogen's checkout: exit 2, the line naming the option and where a release comes from, nothing written", async () => {
		const cwd = scratch();
		try {
			let stdout = "";
			let stderr = "";
			const code = await run(
				["new", "demo", "--client", "web", "--kind", "spa", "--base", "/"],
				{
					stdout: { write: (text: string) => (stdout += text) },
					stderr: { write: (text: string) => (stderr += text) },
					cwd,
				},
			);
			expect({ code, stdout, stderr }).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: new is refused, nothing written: this is Psytogen's checkout, whose version is on no registry; give --psytogen <directory>, a release packed from it (pnpm release <version>)\n",
			});
			expect(readdirSync(cwd)).toEqual([]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("a release directory holding four of the seven: exit 2, the three absent named, as given, nothing written", async () => {
		const cwd = scratch();
		try {
			const partial = join(cwd, "partial");
			mkdirSync(partial);
			for (const name of ["cli", "generator", "mapper", "model"])
				cpSync(
					join(releaseDirectory(), `psytogen-${name}.tgz`),
					join(partial, `psytogen-${name}.tgz`),
				);
			expect(
				await psytogenIn(cwd, "new", "demo", "--psytogen", "partial"),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: new is refused, nothing written: partial holds no psytogen-flow.tgz, psytogen-observatory.tgz, psytogen-runtime.tgz\n",
			});
			expect(readdirSync(cwd)).toEqual(["partial"]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("a release this build did not pack: a file of the generator's changed, a file more in the command line's, its README.md left out, a tarball that is no gzip: exit 2, the first differing path named, nothing written", async () => {
		const cwd = scratch();
		try {
			const other = join(cwd, "other");
			cpSync(releaseDirectory(), other, { recursive: true });
			const tarball = join(other, "psytogen-generator.tgz");
			const original = readFileSync(tarball);
			const archive = gunzipSync(original);
			const at = archive.indexOf(
				"Psytogen generated this project with `psytogen new`:",
			);
			expect(at).toBeGreaterThan(0);
			archive[at] = "o".charCodeAt(0);
			writeFileSync(tarball, gzipSync(archive));
			const refusal = (file: string, why: string) => ({
				code: 2,
				stdout: "",
				stderr: `psytogen: new is refused, nothing written: other is not a release of this build: ${file} ${why}; pack one from this build (pnpm release <version>, in Psytogen's checkout)\n`,
			});
			expect(
				await psytogenIn(cwd, "new", "demo", "--psytogen", "other"),
			).toEqual(
				refusal(
					"psytogen-generator.tgz",
					"differs at templates/project/README.md",
				),
			);
			writeFileSync(tarball, original);
			const cli = join(other, "psytogen-cli.tgz");
			const packed = gunzipSync(readFileSync(cli));
			const header = Buffer.alloc(512);
			header.write("package/dist/zzz-extra.js", 0, "utf8");
			header.write("0000644\0", 100, "utf8");
			header.write("0000000\0", 108, "utf8");
			header.write("0000000\0", 116, "utf8");
			header.write("00000000003\0", 124, "utf8");
			header.write("00000000000\0", 136, "utf8");
			header.fill(" ", 148, 156);
			header.write("0", 156, "utf8");
			header.write("ustar\0", 257, "utf8");
			header.write("00", 263, "utf8");
			let sum = 0;
			for (const byte of header) sum += byte;
			header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "utf8");
			const body = Buffer.alloc(512);
			body.write("x;\n", 0, "utf8");
			writeFileSync(
				cli,
				gzipSync(
					Buffer.concat([
						packed.subarray(0, packed.length - 1024),
						header,
						body,
						Buffer.alloc(1024),
					]),
				),
			);
			expect(
				await psytogenIn(cwd, "new", "demo", "--psytogen", "other"),
			).toEqual(refusal("psytogen-cli.tgz", "differs at dist/zzz-extra.js"));
			const readme = packed.indexOf("package/README.md\0");
			const size = Number.parseInt(
				packed.toString("utf8", readme + 124, readme + 135),
				8,
			);
			writeFileSync(
				cli,
				gzipSync(
					Buffer.concat([
						packed.subarray(0, readme),
						packed.subarray(readme + 512 + Math.ceil(size / 512) * 512),
					]),
				),
			);
			expect(
				await psytogenIn(cwd, "new", "demo", "--psytogen", "other"),
			).toEqual(refusal("psytogen-cli.tgz", "differs at README.md"));
			writeFileSync(cli, "not an archive\n");
			expect(
				await psytogenIn(cwd, "new", "demo", "--psytogen", "other"),
			).toEqual(refusal("psytogen-cli.tgz", "is not a tarball"));
			expect(readdirSync(cwd)).toEqual(["other"]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("with no --dir: ./<name> under the current directory", async () => {
		const cwd = scratch();
		try {
			const result = await psytogenIn(cwd, "new", "demo");
			expect(result.code).toBe(0);
			expect(result.stdout).toBe(
				`written ${firstRun(WITH_AUTH).length} · skipped 0\n${next("demo")}`,
			);
			expect(readdirSync(cwd)).toEqual(["demo"]);
			expect(filesUnder(join(cwd, "demo"))).toEqual(firstRun(WITH_AUTH));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("--no-auth: the hand-written list without auth, no better-auth, kysely or auth dependency", async () => {
		const cwd = scratch();
		try {
			const result = await psytogenIn(cwd, "new", "demo", "--no-auth");
			expect(result).toEqual({
				code: 0,
				stdout: `written ${firstRun(NO_AUTH).length} · skipped 0\n${next("demo")}`,
				stderr: "",
			});
			const dir = join(cwd, "demo");
			expect(filesUnder(dir)).toEqual(firstRun(NO_AUTH));
			for (const file of ["package.json", "backend/package.json"]) {
				const json = JSON.parse(readFileSync(join(dir, file), "utf8"));
				const names = Object.keys({
					...json.dependencies,
					...json.devDependencies,
				});
				for (const name of ["better-auth", "kysely", "auth"]) {
					expect(names).not.toContain(name);
				}
			}
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("--no-server: the next steps pnpm install and pnpm check; the adds of modules with no entity, services, gateways, ports, adapters, templates and commands written, the runner handing noJournal; every add needing a server or a journal refused in one line, exit 2, no byte written, and a service's role refused as needing sign-in; with --client refused", async () => {
		const cwd = scratch();
		try {
			const made = await psytogenIn(cwd, "new", "demo", "--no-server");
			expect(made.code, made.stderr).toBe(0);
			expect(made.stdout).toMatch(
				/\nnext:\n {2}cd demo\n {2}pnpm install\n {2}pnpm check\n$/,
			);
			const dir = join(cwd, "demo");
			for (const args of [
				["module", "Tool"],
				["service", "Tool.inspect"],
				["gateway", "Tool.rates", "--reaches", "a rates API"],
				["port", "Tool.payments"],
				["adapter", "Tool.payments.card"],
				["template", "Tool.welcome"],
				["surface", "Tool.hello", "--binding", "command"],
			]) {
				const added = await psytogenIn(dir, "add", ...args);
				expect(added.code, `${args.join(" ")}: ${added.stderr}`).toBe(0);
			}
			expect(
				readFileSync(
					join(dir, "backend/src/wiring/command-runner/main.ts"),
					"utf8",
				),
			).toContain("store: noJournal,");
			const bytes = () =>
				filesUnder(dir).map((path) => [
					path,
					readFileSync(join(dir, path), "utf8"),
				]);
			const before = bytes();
			for (const [kind, ...rest] of [
				["entity", "Tool"],
				["surface", "Tool.list", "--binding", "trpc"],
				["client", "web", "--kind", "spa", "--base", "/"],
				["flow", "Tool.run"],
				["table", "Tool.note"],
				["provisioning"],
			] as [string, ...string[]][]) {
				expect(await psytogenIn(dir, "add", kind, ...rest)).toEqual({
					code: 2,
					stdout: "",
					stderr: `psytogen: add ${kind} is refused, nothing written: this project has no server and keeps no journal (no backend/src/wiring/server/app.ts); its one host is the command runner\n`,
				});
			}
			expect(
				await psytogenIn(
					dir,
					...["add", "service", "Tool.audit", "--access", "role:admin"],
				),
			).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: --access role:admin needs auth: this project has no sign-in (no backend/src/modules/Auth/hooks.ts), so a service names no role\n",
			});
			expect(bytes()).toEqual(before);
			const client = await psytogenIn(
				cwd,
				...["new", "other", "--no-server", "--client", "web"],
				...["--kind", "spa", "--base", "/"],
			);
			expect(client.code).toBe(2);
			oneLine(client.stderr);
			expect(client.stderr).toContain(
				"--no-server takes no --client: a client is served by the server",
			);
			expect(existsSync(join(cwd, "other"))).toBe(false);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("into a directory holding one of the files: the rest written, that one skipped and printed, byte-equal, exit 0", async () => {
		const cwd = scratch();
		try {
			mkdirSync(join(cwd, "demo"));
			writeFileSync(join(cwd, "demo/CLAUDE.md"), "mine\n");
			const result = await psytogenIn(cwd, "new", "demo");
			expect(result).toEqual({
				code: 0,
				stdout: `written ${firstRun(WITH_AUTH).length - 1} · skipped 1\n  CLAUDE.md\n${next("demo")}`,
				stderr: "",
			});
			expect(readFileSync(join(cwd, "demo/CLAUDE.md"), "utf8")).toBe("mine\n");
			expect(filesUnder(join(cwd, "demo"))).toEqual(firstRun(WITH_AUTH));
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("a second run writes nothing, prints every path as skipped and no next steps, changes no byte, exit 0", async () => {
		const cwd = scratch();
		try {
			await psytogenIn(cwd, "new", "demo");
			const before = WITH_AUTH.map((f) =>
				readFileSync(join(cwd, "demo", f), "utf8"),
			);
			const result = await psytogenIn(cwd, "new", "demo");
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${WITH_AUTH.length}`,
					...WITH_AUTH.map((f) => `  ${f}`),
					"",
				].join("\n"),
				stderr: "",
			});
			expect(
				WITH_AUTH.map((f) => readFileSync(join(cwd, "demo", f), "utf8")),
			).toEqual(before);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("--dir . in an empty directory: the next steps with no cd line; adopting a directory holding a package.json: none", async () => {
		const cwd = scratch();
		try {
			const here = join(cwd, "here");
			mkdirSync(here);
			expect(await psytogenIn(here, "new", "shop", "--dir", ".")).toEqual({
				code: 0,
				stdout: `written ${firstRun(WITH_AUTH).length} · skipped 0\n${next(undefined)}`,
				stderr: "",
			});
			const adopted = join(cwd, "adopted");
			mkdirSync(adopted);
			writeFileSync(join(adopted, "package.json"), '{ "name": "shop" }\n');
			expect(await psytogenIn(adopted, "new", "shop", "--dir", ".")).toEqual({
				code: 0,
				stdout: `written ${firstRun(WITH_AUTH).length - 1} · skipped 1\n  package.json\n`,
				stderr: "",
			});
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("a directory holding a character outside [A-Za-z0-9_./-] is quoted in the cd line, a single quote within written '\\''", async () => {
		const cwd = scratch();
		try {
			const result = await psytogenIn(cwd, "new", "demo", "--dir", "my dem'o");
			expect(result).toEqual({
				code: 0,
				stdout: `written ${firstRun(WITH_AUTH).length} · skipped 0\n${next("'my dem'\\''o'")}`,
				stderr: "",
			});
			expect(readdirSync(cwd)).toEqual(["my dem'o"]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("into a directory holding another package, or one whose package.json names none or does not parse: exit 2, one line, only the package.json there; the project's own directory again: written 0", async () => {
		const cwd = scratch();
		try {
			const give =
				"give an empty directory, or the directory of the project shop";
			for (const [text, says] of [
				['{"name":"other"}', 'package.json is the package "other", not "shop"'],
				["{}", "package.json names no package"],
				["{ not json", "package.json does not parse"],
			] as const) {
				const other = mkdtempSync(join(cwd, "other-"));
				writeFileSync(join(other, "package.json"), text);
				expect(
					await psytogenIn(other, "new", "shop", "--dir", "."),
					text,
				).toEqual({
					code: 2,
					stdout: "",
					stderr: `psytogen: new is refused, nothing written: ${says}; ${give}\n`,
				});
				expect(readdirSync(other)).toEqual(["package.json"]);
			}
			expect((await psytogenIn(cwd, "new", "shop")).code).toBe(0);
			const again = await psytogenIn(cwd, "new", "shop");
			expect(again.code).toBe(0);
			expect(
				again.stdout.startsWith(`written 0 · skipped ${WITH_AUTH.length}\n`),
			).toBe(true);
			expect(
				(await psytogenIn(cwd, "new", "other", "--dir", "shop")).stderr,
			).toBe(
				'psytogen: new is refused, nothing written: shop/package.json is the package "shop", not "other"; give an empty directory, or the directory of the project other\n',
			);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("--dir naming a file, or a directory under one: exit 2, one line naming the file as given, nothing written", async () => {
		const cwd = scratch();
		try {
			writeFileSync(join(cwd, "afile"), "x\n");
			for (const dir of ["afile", "afile/sub"]) {
				expect(await psytogenIn(cwd, "new", "shop", "--dir", dir)).toEqual({
					code: 2,
					stdout: "",
					stderr:
						"psytogen: new is refused, nothing written: afile is a file\n",
				});
			}
			expect(readdirSync(cwd)).toEqual(["afile"]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("node_modules is refused as a project name; server and docs are written", async () => {
		const cwd = scratch();
		try {
			expect(await psytogenIn(cwd, "new", "node_modules")).toEqual({
				code: 2,
				stdout: "",
				stderr:
					'psytogen: the project name "node_modules" is refused: the project\'s own layout uses it\n',
			});
			expect(readdirSync(cwd)).toEqual([]);
			for (const name of ["backend", "docs"]) {
				expect((await psytogenIn(cwd, "new", name)).code, name).toBe(0);
			}
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	const refused: [string, string[], string][] = [
		["no name", ["new"], "new needs a project name: psytogen new <name>"],
		[
			"a second positional",
			["new", "demo", "extra"],
			'unexpected argument "extra"',
		],
		[
			"a bad name, naming the rule",
			["new", "Demo"],
			'the project name "Demo" must be lower-case letters, digits, "-", "." and "_", starting with a letter or a digit',
		],
		["an empty name", ["new", ""], "the project name is empty"],
		[
			"--include on new",
			["new", "demo", "--include", "x"],
			"--include does not apply to new; it applies to check, map, diff and view",
		],
		[
			"--external on new",
			["new", "demo", "--external", "x"],
			"--external does not apply to new; it applies to check, map, diff and view",
		],
		[
			"--reader on new",
			["new", "demo", "--reader", "none"],
			"--reader does not apply to new; it applies to check, map, diff and view",
		],
		[
			"--service on new",
			["new", "demo", "--service", "backend"],
			"--service does not apply to new; it applies to check, map, diff and view",
		],
		[
			"--format on new",
			["new", "demo", "--format", "json"],
			"--format does not apply to new; it applies to check, map, diff, drift, trace, versions, resume, migrate, refold, reprice and plan",
		],
		[
			"--out on new",
			["new", "demo", "--out", "x"],
			"--out does not apply to new; it applies to check, map, diff, trace and history",
		],
		["--dir missing its value", ["new", "demo", "--dir"], "--dir"],
		[
			"--no-auth on check",
			["check", ".", "--no-auth"],
			"--no-auth does not apply to check; it applies to new",
		],
		[
			"--dir on map",
			["map", ".", "--dir", "x"],
			"--dir does not apply to map; it applies to new",
		],
		[
			"--harness on check",
			["check", ".", "--harness", "agents"],
			"--harness does not apply to check; it applies to new",
		],
		[
			"--harness on add",
			["add", "client", "--harness", "agents"],
			"--harness does not apply to add client; it applies to new",
		],
		[
			"a harness not in the table, naming the four",
			["new", "demo", "--harness", "other"],
			"claude, agents, gemini, copilot",
		],
		["--harness missing its value", ["new", "demo", "--harness"], "--harness"],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			const cwd = scratch();
			try {
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(readdirSync(cwd)).toEqual([]);
				expect(existsSync(join(cwd, "demo"))).toBe(false);
			} finally {
				rmSync(cwd, { recursive: true, force: true });
			}
		});
	}

	test("an option map, diff or view took once is refused as gone, with what stands in its place: exit 2, one line, nothing written", async () => {
		const cwd = scratch();
		try {
			for (const [argv, says] of [
				[
					["map", ".", "--format", "html", "--link-base", "x"],
					"--link-base is no longer an option: a page map or diff writes links to no file",
				],
				[
					["diff", "a", "b", "--link-base=x"],
					"--link-base is no longer an option: a page map or diff writes links to no file",
				],
				[
					["view", "--live"],
					"--live is no longer an option: psytogen view is the one live page",
				],
			] as const) {
				expect(await psytogenIn(cwd, ...argv), argv.join(" ")).toEqual({
					code: 2,
					stdout: "",
					stderr: `psytogen: ${says}\n`,
				});
			}
			expect(readdirSync(cwd)).toEqual([]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});

	test("--mapper and --cli are no options, refused by the parse on new and on add flow; --flow is add surface's alone and --psytogen new's and drift's; exit 2, one line, nothing written", async () => {
		const cwd = scratch();
		try {
			for (const option of ["mapper", "cli"]) {
				for (const argv of [
					["new", "demo", `--${option}`, "x"],
					["add", "flow", "Order.fulfil", `--${option}`, "x"],
				]) {
					expect(await psytogenIn(cwd, ...argv), argv.join(" ")).toEqual({
						code: 2,
						stdout: "",
						stderr: `psytogen: Unknown option '--${option}'. To specify a positional argument starting with a '-', place it at the end of the command after '--', as in '-- "--${option}"\n`,
					});
				}
			}
			for (const [argv, command] of [
				[["new", "demo", "--flow", "x"], "new"],
				[["add", "flow", "Order.fulfil", "--flow", "x"], "add flow"],
			] as const) {
				expect(await psytogenIn(cwd, ...argv), command).toEqual({
					code: 2,
					stdout: "",
					stderr: `psytogen: --flow does not apply to ${command}; it applies to add surface\n`,
				});
			}
			for (const [argv, command] of [
				[["check", ".", "--psytogen", "x"], "check"],
				[["add", "flow", "Order.fulfil", "--psytogen", "x"], "add flow"],
				[["add", "module", "Order", "--psytogen", "x"], "add module"],
			] as const) {
				expect(await psytogenIn(cwd, ...argv), command).toEqual({
					code: 2,
					stdout: "",
					stderr: `psytogen: --psytogen does not apply to ${command}; it applies to drift and new\n`,
				});
			}
			expect(readdirSync(cwd)).toEqual([]);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	});
});

const LINE =
	"run pnpm install, to install what the client's kind adds to the back end's package written into backend/package.json: @fastify/static@10.1.12";

describe("psytogen new --client and psytogen add client", () => {
	const fixture = (dir: string, file: string) =>
		readFileSync(join(REPO, "packages/generator/fixtures", dir, file), "utf8")
			.trimEnd()
			.split("\n");
	const PROJECT = [...fixture("new", "expected-files.txt"), ...VENDOR];
	const PROJECT_NO_AUTH = [
		...fixture("new", "expected-files-no-auth.txt"),
		...VENDOR,
	];
	const CLIENT = fixture("add-client", "expected-files.txt");
	const CLIENT_NO_AUTH = fixture("add-client", "expected-files-no-auth.txt");
	const sorted = (paths: string[]) =>
		[...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	function tree(dir: string): Record<string, string> {
		const out: [string, string][] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push([path, readFileSync(join(at, entry.name), "utf8")]);
			}
		};
		walk(dir, "");
		return Object.fromEntries(
			out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
		);
	}

	async function inScratch(body: (cwd: string) => Promise<void>) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-client-"));
		try {
			await body(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const SERVES = {
		none: "the server on http://127.0.0.1:3000",
		spa: "the server on http://127.0.0.1:3000, the client web on http://localhost:5173",
		ssr: "the server and its pages on http://127.0.0.1:3000",
	} as const;

	const next = (form: keyof typeof SERVES) =>
		[
			"next:",
			"  cd demo",
			"  cp .env.example .env",
			`  docker compose up -d --wait  (${SERVES[form]})`,
			"or, the server on this machine (never both at once: they take the same ports):",
			"  cp .env.example .env",
			"  docker compose up -d --wait db",
			"  pnpm install",
			"  pnpm --filter ./backend db:deploy",
			"  pnpm dev",
			"",
		].join("\n");

	test("new --client: exit 0, every file written and the next steps, the client's address beside the server's, the project's files and the client's, the client registered", async () => {
		await inScratch(async (cwd) => {
			const result = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: `written ${[...PROJECT, ...CLIENT, RECIPE].length} · skipped 0\n${next("spa")}`,
				stderr: "",
			});
			const files = tree(join(cwd, "demo"));
			expect(Object.keys(files)).toEqual(
				sorted([...PROJECT, ...CLIENT, RECIPE]),
			);
			expect(files["backend/psytogen.ts"]).toContain(
				'export const web = psytogen.defineClient({\n\tname: "web",',
			);
			expect(files["backend/psytogen.ts"]).not.toContain("AuthRequiredRoute");
			expect(files["backend/psytogen.ts"]).not.toContain("psytogen:access");
			expect(files["tsconfig.json"]).toContain(
				'{ "path": "./clients/web" },\n\t\t// psytogen:references',
			);
		});
	});

	test("new --client --no-auth: exit 0, every file written and the next steps, no auth file in the client", async () => {
		await inScratch(async (cwd) => {
			const result = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--no-auth",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: `written ${[...PROJECT_NO_AUTH, ...CLIENT_NO_AUTH, RECIPE].length} · skipped 0\n${next("spa")}`,
				stderr: "",
			});
			const files = tree(join(cwd, "demo"));
			expect(Object.keys(files)).toEqual(
				sorted([...PROJECT_NO_AUTH, ...CLIENT_NO_AUTH, RECIPE]),
			);
			expect(files["clients/web/package.json"]).not.toContain("better-auth");
			expect(files["backend/psytogen.ts"]).not.toContain("AuthRequiredRoute");
		});
	});

	test("new without --client writes no clients/", async () => {
		await inScratch(async (cwd) => {
			const result = await psytogenIn(cwd, "new", "demo");
			expect(result.stdout).toBe(
				`written ${[...PROJECT, RECIPE].length} · skipped 0\n${next("none")}`,
			);
			expect(existsSync(join(cwd, "demo", "clients"))).toBe(false);
			expect(
				readFileSync(join(cwd, "demo/backend/psytogen.ts"), "utf8"),
			).not.toContain("defineClient");
		});
	});

	test("new --client a second time: every path skipped, every path printed, no next steps, no byte changed", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			const before = tree(join(cwd, "demo"));
			const result = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: [
					`written 0 · skipped ${PROJECT.length + CLIENT.length}`,
					...sorted([...PROJECT, ...CLIENT]).map((p) => `  ${p}`),
					"",
				].join("\n"),
				stderr: "",
			});
			expect(tree(join(cwd, "demo"))).toEqual(before);
		});
	});

	for (const [auth, list] of [
		[true, CLIENT],
		[false, CLIENT_NO_AUTH],
	] as const) {
		test(`add client ${auth ? "with" : "without"} auth, with a root: exit 0, written N · skipped 0 (the client's files and those inserted into, compose.yaml, with auth auth.ts and env.ts, backend/package.json and .env.example among them), then the pnpm install line for @fastify/static; a second run writes nothing, prints no line and changes no byte`, async () => {
			await inScratch(async (cwd) => {
				await psytogenIn(cwd, "new", "demo", ...(auth ? [] : ["--no-auth"]));
				const result = await psytogenIn(
					cwd,
					"add",
					"client",
					"web",
					"demo",
					"--kind",
					"spa",
					"--base",
					"/",
				);
				expect(result).toEqual({
					code: 0,
					stdout: tally(`written N · skipped 0\n${LINE}\n`),
					stderr: "",
				});
				const project = join(cwd, "demo");
				const before = tree(project);
				expect(
					Object.keys(before).filter(
						(p) =>
							p.startsWith("clients/web/") ||
							p.startsWith("backend/src/paths/") ||
							p.startsWith("backend/src/providers/pages/") ||
							p.startsWith("backend/src/wiring/clients/web/"),
					),
				).toEqual(list);
				const again = await psytogenIn(
					project,
					"add",
					"client",
					"web",
					"--kind",
					"spa",
					"--base",
					"/",
				);
				expect(again).toEqual({
					code: 0,
					stdout: [
						`written 0 · skipped ${list.length}`,
						...list.map((p) => `  ${p}`),
						"",
					].join("\n"),
					stderr: "",
				});
				expect(tree(project)).toEqual(before);
			});
		});
	}

	test("add client with an anchor absent: refused, one line naming the file and the marker, nothing written, exit 2", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const path = join(cwd, "demo/backend/psytogen.ts");
			writeFileSync(
				path,
				readFileSync(path, "utf8").replace("// psytogen:clients\n", ""),
			);
			const before = tree(join(cwd, "demo"));
			const result = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: add client is refused, nothing written: backend/psytogen.ts holds no single // psytogen:clients\n",
			});
			expect(tree(join(cwd, "demo"))).toEqual(before);
		});
	});

	for (const form of ["spa", "ssr"] as const) {
		test(`add client --kind ${form} on a project new wrote leaves compose.yaml byte-equal to new --client ${form}'s`, async () => {
			await inScratch(async (cwd) => {
				await psytogenIn(
					cwd,
					"new",
					"demo",
					"--dir",
					"a",
					"--client",
					"web",
					"--kind",
					form,
					"--base",
					"/",
				);
				await psytogenIn(cwd, "new", "demo", "--dir", "b");
				const before = readFileSync(join(cwd, "b/compose.yaml"), "utf8");
				const added = await psytogenIn(
					cwd,
					"add",
					"client",
					"web",
					"b",
					"--kind",
					form,
					"--base",
					"/",
				);
				expect(added.code).toBe(0);
				const after = readFileSync(join(cwd, "b/compose.yaml"), "utf8");
				expect(after).not.toBe(before);
				expect(after).toBe(readFileSync(join(cwd, "a/compose.yaml"), "utf8"));
			});
		});
	}

	test("add client --kind spa on a compose.yaml without the anchors: exit 0, no byte of it changed, written one fewer, each of its lines printed to add by hand naming # psytogen:<anchor>", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const path = join(cwd, "demo/compose.yaml");
			const older = readFileSync(path, "utf8")
				.split("\n")
				.filter((line) => !line.trim().startsWith("# psytogen:"))
				.join("\n");
			writeFileSync(path, older);
			const result = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					[
						"written N · skipped 0",
						"add by hand to compose.yaml (no single # psytogen:client-volumes):",
						"  - client_web_node_modules:/app/clients/web/node_modules",
						"  - ./clients/web/node_modules/.compose:/keep/clients/web",
						"add by hand to compose.yaml (no single # psytogen:client-volume-names): client_web_node_modules:",
						`add by hand to compose.yaml (no single # psytogen:client-environment): WEB_PORT: \${WEB_PORT:-5173}`,
						`add by hand to compose.yaml (no single # psytogen:client-ports): - "127.0.0.1:\${WEB_PORT:-5173}:\${WEB_PORT:-5173}"`,
						LINE,
						"",
					].join("\n"),
				),
				stderr: "",
			});
			expect(readFileSync(path, "utf8")).toBe(older);
		});
	});

	test("add client --kind ssr on a project with an spa client: refused, one line naming its form, nothing written, exit 2", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			const before = tree(join(cwd, "demo"));
			const result = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"ssr",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 2,
				stdout: "",
				stderr:
					'psytogen: add client is refused, nothing written: backend/psytogen.ts declares the client web with form "spa", not "ssr"\n',
			});
			expect(tree(join(cwd, "demo"))).toEqual(before);
		});
	});

	test("new --client ssr into a directory whose project has an spa client: refused before new writes, a file of new's absent left absent, exit 2", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			rmSync(join(cwd, "demo", ".env.example"));
			const before = tree(join(cwd, "demo"));
			const result = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--client",
				"web",
				"--kind",
				"ssr",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 2,
				stdout: "",
				stderr:
					'psytogen: new --client is refused, nothing written: backend/psytogen.ts declares the client web with form "spa", not "ssr"\n',
			});
			expect(tree(join(cwd, "demo"))).toEqual(before);
			expect(existsSync(join(cwd, "demo", ".env.example"))).toBe(false);
		});
	});

	const SSR = fixture("add-client/ssr", "expected-files.txt");
	const SSR_NO_AUTH = fixture("add-client/ssr", "expected-files-no-auth.txt");
	const SSR_PATCH = {
		dependencies: {
			"@fastify/middie": "9.3.6",
			"@fastify/static": "10.1.12",
			react: "19.3.1",
			"react-dom": "19.3.1",
			"react-router": "8.5.3",
		},
		devDependencies: { vite: "8.3.7" },
		dev: "NODE_ENV=development node --watch-path=src src/wiring/server/index.ts",
	};
	for (const [auth, project, client] of [
		[true, PROJECT, SSR],
		[false, PROJECT_NO_AUTH, SSR_NO_AUTH],
	] as const) {
		test(`new --client ssr${auth ? "" : " --no-auth"}: exit 0, every file written and the next steps, the server serving the pages, backend/package.json holding the web provider's dependencies and the dev script`, async () => {
			await inScratch(async (cwd) => {
				const result = await psytogenIn(
					cwd,
					"new",
					"demo",
					...(auth ? [] : ["--no-auth"]),
					"--client",
					"web",
					"--kind",
					"ssr",
					"--base",
					"/",
				);
				expect(result).toEqual({
					code: 0,
					stdout: `written ${[...project, ...client, RECIPE].length} · skipped 0\n${next("ssr")}`,
					stderr: "",
				});
				const files = tree(join(cwd, "demo"));
				expect(Object.keys(files)).toEqual(
					sorted([...project, ...client, RECIPE]),
				);
				const server = JSON.parse(files["backend/package.json"] as string);
				expect(server.scripts.dev).toBe(SSR_PATCH.dev);
				for (const [key, value] of Object.entries(SSR_PATCH.dependencies)) {
					expect(server.dependencies[key], key).toBe(value);
				}
				expect(server.devDependencies.vite).toBe("8.3.7");
				expect(files["backend/psytogen.ts"]).toContain('\tform: "ssr",\n');
				expect(files["backend/src/wiring/server/app.ts"]).toContain(
					"\tmountWebClient(app);\n",
				);
			});
		});
	}

	test("add client --kind ssr on a project new wrote: written N · skipped 0 (.env.example given SITE_ORIGIN and compose.yaml the client's volume among them), the dependencies written into backend/package.json, the dev script left alone and its line printed by hand", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const path = join(cwd, "demo/backend/package.json");
			const before = readFileSync(path, "utf8");
			const result = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"ssr",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					[
						"written N · skipped 0",
						"run pnpm install, to install what the client's kind adds to the back end's package written into backend/package.json: @fastify/middie@9.3.6 @fastify/static@10.1.12 react@19.3.1 react-dom@19.3.1 react-router@8.5.3 vite@8.3.7",
						"run by hand, for what the client's kind adds to the back end's package: pnpm --filter @demo/backend pkg set 'scripts.dev=NODE_ENV=development node --watch-path=src src/wiring/server/index.ts'",
						"",
					].join("\n"),
				),
				stderr: "",
			});
			const json = JSON.parse(readFileSync(path, "utf8"));
			expect(json.scripts).toEqual(JSON.parse(before).scripts);
			expect(json.dependencies["react-router"]).toBe("8.5.3");
			expect(json.devDependencies.vite).toBe("8.3.7");
		});
	});

	const refused: [string, string[], string][] = [
		[
			"a second positional root",
			["add", "client", "web", "demo", "extra"],
			'unexpected argument "extra"',
		],
		[
			"--client on add",
			[
				"add",
				"client",
				"demo",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			],
			"--client does not apply to add client; it applies to new and add page",
		],
		[
			"--client on check",
			["check", "demo", "--client", "web", "--kind", "spa", "--base", "/"],
			"--client does not apply to check; it applies to new and add page",
		],
		[
			"--binding on add client",
			["add", "client", "demo", "--binding", "trpc"],
			"--binding does not apply to add client; it applies to add surface",
		],
		[
			"--name, which is not an option",
			["add", "client", "demo", "--name", "web"],
			"--name",
		],
		[
			"no psytogen.ts",
			["add", "client", "web", "nowhere", "--kind", "spa", "--base", "/"],
			"no psytogen.ts",
		],
		[
			"new --client with no form",
			["new", "demo2", "--client"],
			"--client needs a client name",
		],
		[
			"new --client with another option after it",
			["new", "demo2", "--client", "--no-auth"],
			"--client needs a client name",
		],
		[
			"new --client= (empty)",
			["new", "demo2", "--client="],
			"--client needs a client name",
		],
		[
			"add client --kind= (empty)",
			["add", "client", "demo", "--kind="],
			"add client needs --kind <form>; the forms are spa, ssr",
		],
		[
			"new --client naming no form",
			["new", "demo2", "--client", "web", "--kind", "nope", "--base", "/"],
			"--kind nope: no such client form; the forms are spa, ssr",
		],
		[
			"add client with no --kind",
			["add", "client", "demo"],
			"add client needs --kind <form>; the forms are spa, ssr",
		],
		[
			"add client --kind with no form",
			["add", "client", "demo", "--kind"],
			"add client needs --kind <form>; the forms are spa, ssr",
		],
		[
			"add client --kind naming no form",
			["add", "client", "demo", "--kind", "nope"],
			"--kind nope: no such client form; the forms are spa, ssr",
		],
		[
			"--kind on add module",
			["add", "module", "Order", "demo", "--kind", "spa"],
			"--kind does not apply to add module; it applies to new, add surface and add client",
		],
	];
	for (const [name, argv, says] of refused) {
		test(`exit 2, one line, nothing written: ${name}`, async () => {
			await inScratch(async (cwd) => {
				await psytogenIn(cwd, "new", "demo");
				const before = tree(cwd);
				const { code, stdout, stderr } = await psytogenIn(cwd, ...argv);
				expect(code).toBe(2);
				expect(stdout).toBe("");
				oneLine(stderr);
				expect(stderr).toContain(says);
				expect(tree(cwd)).toEqual(before);
			});
		});
	}

	test("a back-end package with no @psytogen/mapper dependency: exit 2 naming it, nothing written", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const path = join(cwd, "demo/backend/package.json");
			const json = JSON.parse(readFileSync(path, "utf8"));
			delete json.dependencies["@psytogen/mapper"];
			writeFileSync(path, JSON.stringify(json));
			const before = tree(cwd);
			const { code, stdout, stderr } = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toContain("@psytogen/mapper");
			expect(tree(cwd)).toEqual(before);
		});
	});
});

describe("psytogen new --harness and the briefing's bullets", () => {
	const GENERATOR = join(REPO, "packages/generator");
	const WITH_AUTH = [
		...readFileSync(join(GENERATOR, "fixtures/new/expected-files.txt"), "utf8")
			.trimEnd()
			.split("\n"),
		...VENDOR,
		RECIPE,
	];
	const ADD_CLIENT_FILES = readFileSync(
		join(GENERATOR, "fixtures/add-client/expected-files.txt"),
		"utf8",
	)
		.trimEnd()
		.split("\n");
	const CLIENT_BULLET = (() => {
		const lines = readFileSync(
			join(GENERATOR, "fixtures/add-client/expected-lines.txt"),
			"utf8",
		)
			.trimEnd()
			.split("\n");
		const start = lines.indexOf("== CLAUDE.md runtime") + 1;
		const end = lines.findIndex(
			(line, i) => i >= start && line.startsWith("=="),
		);
		return lines.slice(start, end < 0 ? lines.length : end);
	})();

	function filesUnder(dir: string): string[] {
		const out: string[] = [];
		const walk = (at: string, prefix: string) => {
			for (const entry of readdirSync(at, { withFileTypes: true })) {
				const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
				if (entry.isDirectory()) walk(join(at, entry.name), path);
				else out.push(path);
			}
		};
		walk(dir, "");
		return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	}

	async function inScratch(body: (cwd: string) => Promise<void>) {
		const cwd = mkdtempSync(join(tmpdir(), "psytogen-harness-"));
		try {
			await body(cwd);
		} finally {
			rmSync(cwd, { recursive: true, force: true });
		}
	}

	const next = (serves: string) =>
		[
			"next:",
			"  cd demo",
			"  cp .env.example .env",
			`  docker compose up -d --wait  (${serves})`,
			"or, the server on this machine (never both at once: they take the same ports):",
			"  cp .env.example .env",
			"  docker compose up -d --wait db",
			"  pnpm install",
			"  pnpm --filter ./backend db:deploy",
			"  pnpm dev",
			"",
		].join("\n");

	test("the client's bullet is in the fixture: three lines, the first a bullet naming the client, the last its Detail: line naming the topic project-client", () => {
		expect(CLIENT_BULLET).toHaveLength(3);
		expect(CLIENT_BULLET[0]).toMatch(/^- The client `web`: /);
		expect(CLIENT_BULLET.at(-1)).toBe(
			"  Detail: `pnpm psytogen project-client --help`.",
		);
	});

	for (const [harness, path] of [
		["claude", "CLAUDE.md"],
		["agents", "AGENTS.md"],
		["gemini", "GEMINI.md"],
		["copilot", ".github/copilot-instructions.md"],
	] as const) {
		test(`new demo --harness ${harness}: every file written and the next steps, the briefing at ${path} and at no other row's path, exit 0`, async () => {
			await inScratch(async (cwd) => {
				const result = await psytogenIn(
					cwd,
					"new",
					"demo",
					"--harness",
					harness,
				);
				expect(result).toEqual({
					code: 0,
					stdout: `written ${WITH_AUTH.length} · skipped 0\n${next("the server on http://127.0.0.1:3000")}`,
					stderr: "",
				});
				const list = WITH_AUTH.map((p) => (p === "CLAUDE.md" ? path : p)).sort(
					(a, b) => (a < b ? -1 : a > b ? 1 : 0),
				);
				expect(filesUnder(join(cwd, "demo"))).toEqual(list);
			});
		});
	}

	test("new demo --harness agents --client: AGENTS.md holds the client's bullet above its anchor, once; no CLAUDE.md; every file written and the next steps", async () => {
		await inScratch(async (cwd) => {
			const result = await psytogenIn(
				cwd,
				"new",
				"demo",
				"--harness",
				"agents",
				"--client",
				"web",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: `written ${WITH_AUTH.length + ADD_CLIENT_FILES.length} · skipped 0\n${next("the server on http://127.0.0.1:3000, the client web on http://localhost:5173")}`,
				stderr: "",
			});
			const agents = readFileSync(join(cwd, "demo/AGENTS.md"), "utf8");
			expect(agents).toContain(
				`${CLIENT_BULLET.join("\n")}\n<!-- psytogen:runtime -->\n`,
			);
			expect(agents.split(CLIENT_BULLET[0] as string)).toHaveLength(2);
			expect(existsSync(join(cwd, "demo/CLAUDE.md"))).toBe(false);
		});
	});

	const printed = (file: string) => [
		`add by hand to ${file} (no single <!-- psytogen:runtime -->):`,
		...CLIENT_BULLET.map((line) => `  ${line}`),
	];

	test("a second anchor line in the briefing: add client prints the bullet to add by hand, the briefing byte-equal", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const path = join(cwd, "demo/CLAUDE.md");
			writeFileSync(
				path,
				`${readFileSync(path, "utf8")}\n<!-- psytogen:runtime -->\n`,
			);
			const before = readFileSync(path, "utf8");
			const result = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					["written N · skipped 0", ...printed("CLAUDE.md"), LINE, ""].join(
						"\n",
					),
				),
				stderr: "",
			});
			expect(readFileSync(path, "utf8")).toBe(before);
		});
	});

	test("the briefing renamed outside the table: not found, the bullet printed, nothing inserted", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo");
			const project = join(cwd, "demo");
			const text = readFileSync(join(project, "CLAUDE.md"), "utf8");
			rmSync(join(project, "CLAUDE.md"));
			writeFileSync(join(project, "BRIEFING.md"), text);
			const result = await psytogenIn(
				cwd,
				"add",
				"client",
				"web",
				"demo",
				"--kind",
				"spa",
				"--base",
				"/",
			);
			expect(result).toEqual({
				code: 0,
				stdout: tally(
					["written N · skipped 0", ...printed("CLAUDE.md"), LINE, ""].join(
						"\n",
					),
				),
				stderr: "",
			});
			expect(readFileSync(join(project, "BRIEFING.md"), "utf8")).toBe(text);
			expect(existsSync(join(project, "CLAUDE.md"))).toBe(false);
		});
	});

	test("add ways-of-working on a --harness agents project lacking the section names AGENTS.md", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo", "--harness", "agents");
			const path = join(cwd, "demo/AGENTS.md");
			const heading = "## Read in this order";
			const lines = readFileSync(path, "utf8").split("\n");
			const start = lines.indexOf(heading);
			const end = lines.findIndex((line, i) => i > start && line === "---");
			writeFileSync(
				path,
				[...lines.slice(0, start), ...lines.slice(end + 2)].join("\n"),
			);
			const result = await psytogenIn(cwd, "add", "ways-of-working", "demo");
			expect(result.code).toBe(0);
			expect(result.stdout).toContain(
				`\nadd by hand to AGENTS.md (no "${heading}" section):\n  ${heading}\n`,
			);
		});
	});

	test("add ways-of-working on a --harness gemini project prints no read-order block", async () => {
		await inScratch(async (cwd) => {
			await psytogenIn(cwd, "new", "demo", "--harness", "gemini");
			const result = await psytogenIn(cwd, "add", "ways-of-working", "demo");
			expect(result.code).toBe(0);
			expect(result.stdout).not.toContain("add by hand");
			expect(result.stdout).not.toContain("## Read in this order");
		});
	});
});
