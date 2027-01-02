import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
	type CheckOutput,
	canonicalJson,
	check,
	extract,
	type Manifest,
	moduleImports,
	readTree,
	renderText,
	serialiseManifest,
} from "@psytogen/mapper";
import { around, writtenIn } from "@psytogen/observatory/model";
import { describe, expect, test, vi } from "vitest";
import { COMMANDS } from "./commands/index.js";
import { mixedInstall } from "./install.js";
import { runPipeline } from "./pipeline.js";
import { topicNames } from "./reference.js";
import { checkoutCommit, versionLine } from "./run.js";
import {
	CLEAN,
	DEVIATING,
	LEDGERS,
	oneLine,
	psytogen,
	psytogenIn,
	READ_BY,
	READ_BY_NONE,
	READER_OPTIONS,
	REF_ACCESS,
	REF_DEVIATIONS,
	REF_SHAPED,
	REF_UNREAD,
	REPO,
	WRITES,
} from "./run.support.js";
import { siteMap } from "./site-map.js";
import { siteMapText } from "./site-map-text.js";

vi.setConfig({ testTimeout: 30_000 });

describe("psytogen check", () => {
	test("on the clean fixture: exit 0, no deviation", async () => {
		const { code, stdout, stderr } = await psytogen("check", CLEAN);
		expect(code).toBe(0);
		expect(stderr).toBe("");
		expect(stdout).toBe(
			[
				READ_BY_NONE,
				"deviations: 0",
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 0",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"coverage: 3/4 = 0.7500",
				"coverage, opted-out files not counted: 3/4 = 0.7500",
				"",
			].join("\n"),
		);
	});

	test("on the page-render fixture's prerender: true copy: unread text: 1, the config and its first line under it, no deviation, exit 0", async () => {
		const copy = mkdtempSync(join(tmpdir(), "psytogen-unread-"));
		try {
			cpSync(join(REPO, "packages/mapper/fixtures/page-render"), copy, {
				recursive: true,
			});
			const config = join(copy, "site/react-router.config.ts");
			writeFileSync(
				config,
				readFileSync(config, "utf8").replace(
					"prerender: [urls.about()],",
					"prerender: true,",
				),
			);
			const { code, stdout, stderr } = await psytogen("check", copy);
			expect(stderr).toBe("");
			expect(stdout.split("\n").slice(0, 6)).toEqual([
				READ_BY,
				"deviations: 0",
				"unresolved: 0",
				"unread text: 1",
				"  site/react-router.config.ts: true",
				"undeclared in unmanaged code: 0",
			]);
			expect(code).toBe(0);
		} finally {
			rmSync(copy, { recursive: true, force: true });
		}
	});

	test("on the deviating fixture: exit 1, and exactly the hand-written expected.txt", async () => {
		const expected = readFileSync(
			join(REPO, DEVIATING, "expected.txt"),
			"utf8",
		);
		const { code, stdout, stderr } = await psytogen("check", DEVIATING);
		expect(code).toBe(1);
		expect(stderr).toBe("");
		expect(stdout).toBe(expected);
	});

	test("on the reader's fixture with the reader: exit 1 (its two undeclared pages and its noted relation), sightings in unmanaged code, and JSON that parses back", async () => {
		const text = await psytogen("check", REF_SHAPED, ...READER_OPTIONS);
		expect(text.code).toBe(1);
		const undeclared = /^undeclared in unmanaged code: (\d+)$/m.exec(
			text.stdout,
		);
		expect(Number(undeclared?.[1])).toBeGreaterThan(0);

		const json = await psytogen(
			"check",
			REF_SHAPED,
			...READER_OPTIONS,
			"--format",
			"json",
		);
		expect(json.code).toBe(1);
		const parsed = JSON.parse(json.stdout) as CheckOutput;
		expect(parsed.report.undeclaredInUnmanaged.length).toBeGreaterThan(0);
		expect(parsed.options.reader).toBe("fastify-trpc");
		expect(json.stdout).not.toContain(REPO);
	});

	test("with no flags on the reader's fixture: its settings and the service search give byte for byte what the flags give", async () => {
		const flags = await psytogen("check", REF_SHAPED, ...READER_OPTIONS);
		const none = await psytogen("check", REF_SHAPED);
		expect(none).toEqual(flags);
		expect(none.stdout).toBe(
			[
				READ_BY,
				...REF_DEVIATIONS,
				"unresolved: 0",
				...REF_UNREAD,
				"undeclared in unmanaged code: 10",
				...REF_ACCESS,
				"imports into unmanaged code: 3",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"coverage: 10/29 = 0.3448",
				"coverage, opted-out files not counted: 10/29 = 0.3448",
				"",
			].join("\n"),
		);
		const flagsJson = await psytogen(
			"check",
			REF_SHAPED,
			...READER_OPTIONS,
			"--format",
			"json",
		);
		const noneJson = await psytogen("check", REF_SHAPED, "--format", "json");
		expect(noneJson).toEqual(flagsJson);
		const parsed = JSON.parse(noneJson.stdout) as CheckOutput;
		expect(parsed.report.importsIntoUnmanaged).toStrictEqual([
			{
				file: "backend/src/modules/Orders/router.ts",
				specifier: "../../providers/offers/offers.ts",
				target: "backend/src/providers/offers/offers.ts",
				module: "providers",
			},
			{
				file: "backend/src/modules/Orders/router.ts",
				specifier: "../../providers/procedures/trpc.ts",
				target: "backend/src/providers/procedures/trpc.ts",
				module: "providers",
			},
			{
				file: "backend/src/modules/Orders/routes.ts",
				specifier: "../../providers/offers/offers.ts",
				target: "backend/src/providers/offers/offers.ts",
				module: "providers",
			},
		]);
	});

	test("a flag overrides the settings: the client's globs with the reader's settings give the client counted as managed, its two undeclared pages and its noted relation exit 1", async () => {
		const { code, stdout } = await psytogen(
			"check",
			REF_SHAPED,
			"--include",
			"backend/src/**/*.ts",
			"--include",
			"client/src/**/*.ts",
			"--include",
			"client/src/**/*.tsx",
		);
		expect(code).toBe(1);
		expect(stdout).toContain("undeclared in unmanaged code: 10\n");
		expect(stdout).toContain("coverage: 16/35 = 0.4571\n");
	});

	test("on the read-models fixture: exit 1, exactly the kept-differs and the rebuild-missing deviations, no facts-mutated, and the facts model unowned (the fixture keeps Fact listed by no module)", async () => {
		const { code, stdout, stderr } = await psytogen(
			"check",
			"packages/mapper/fixtures/read-models",
		);
		expect(stderr).toBe("");
		expect(stdout).toBe(
			[
				READ_BY,
				"deviations: 3",
				'  table-unowned backend/prisma/schema.prisma: table "Fact" belongs to no module; list it in the tables of the module that owns it',
				"  rebuild-missing backend/src/modules/Books/missing.ts: read model Tallies declares this rebuild, but no such file was read",
				"  kept-differs backend/src/modules/Books/readModels/Tallies.ts: Tally is written after (update), which read model Tallies does not declare",
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 3",
				"excused writes: 0",
				"writes from unmanaged code: 1",
				"  backend/src/providers/facts.ts: create on Fact",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"coverage: 15/20 = 0.7500",
				"coverage, opted-out files not counted: 15/20 = 0.7500",
				"",
			].join("\n"),
		);
		expect(code).toBe(1);
	});

	test("on the sql-writes fixture: exit 0, no deviation, the writes exactly the hand-written expected.json, nothing unresolved", async () => {
		const SQL_WRITES = "packages/mapper/fixtures/sql-writes";
		const { code, stdout, stderr } = await psytogen("check", SQL_WRITES);
		expect(stderr).toBe("");
		expect(stdout.split("\n").slice(0, 3)).toEqual([
			READ_BY,
			"deviations: 0",
			"unresolved: 0",
		]);
		expect(stdout).toContain("\nread models unwritten: 0\n");
		expect(code).toBe(0);
		const expected = JSON.parse(
			readFileSync(join(REPO, SQL_WRITES, "expected.json"), "utf8"),
		) as { writes: unknown; unresolved: unknown };
		const json = await psytogen("check", SQL_WRITES, "--format", "json");
		const parsed = JSON.parse(json.stdout) as CheckOutput;
		expect(parsed.report.deviations).toEqual([]);
		expect(parsed.reading?.writes).toEqual(expected.writes);
		expect(parsed.reading?.unresolved).toEqual(expected.unresolved);
		expect(parsed.reading?.tableReads).toEqual([
			{
				table: "shelf",
				file: "backend/src/modules/Books/readModels/shelf.ts",
			},
			{
				table: "summary",
				file: "backend/src/modules/Books/readModels/summary.ts",
			},
		]);
	});

	test("on the sql-writes fixture with tally declared after, in a temporary copy: exit 1, exactly one kept-differs, tally written inline", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-sql-writes-"));
		try {
			cpSync(join(REPO, "packages/mapper/fixtures/sql-writes"), dir, {
				recursive: true,
			});
			const declaration = join(dir, "backend/src/modules/Books/readModels.ts");
			const text = readFileSync(declaration, "utf8");
			const planted = text.replace(
				'name: "tally",\n\tmodule: "Books",\n\tfrom: ["Book"],\n\tkept: ["inline"],',
				'name: "tally",\n\tmodule: "Books",\n\tfrom: ["Book"],\n\tkept: ["after"],',
			);
			expect(planted).not.toBe(text);
			writeFileSync(declaration, planted);
			const { code, stdout } = await psytogen("check", dir);
			expect(stdout.split("\n").slice(0, 4)).toEqual([
				READ_BY,
				"deviations: 1",
				"  kept-differs backend/src/modules/Books/readModels/tally.ts: tally is written inline (update), which read model tally does not declare",
				"unresolved: 0",
			]);
			expect(code).toBe(1);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("on the sql-writes fixture with its tags typed as no store's, in a temporary copy: exit 0, no deviation, the five stored read models named unwritten, total (on-read) not", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-sql-writes-"));
		try {
			cpSync(join(REPO, "packages/mapper/fixtures/sql-writes"), dir, {
				recursive: true,
			});
			const untyped =
				"(text: TemplateStringsArray, ...values: unknown[]) => unknown";
			for (const file of [
				"backend/src/providers/store.ts",
				...["badge", "feed", "shelf", "summary", "tally", "total"].map(
					(name) => `backend/src/modules/Books/readModels/${name}.ts`,
				),
			]) {
				const at = join(dir, file);
				writeFileSync(
					at,
					readFileSync(at, "utf8").replace('PostgresStore["sql"]', untyped),
				);
			}
			const { code, stdout, stderr } = await psytogen("check", dir);
			expect(stderr).toBe("");
			const lines = stdout.split("\n");
			expect(lines.slice(0, 2)).toEqual([READ_BY, "deviations: 0"]);
			const at = lines.indexOf("read models unwritten: 5");
			expect(lines.slice(at - 4, at)).toEqual([
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
			]);
			expect(lines.slice(at + 1, at + 6)).toEqual(
				["badge", "feed", "shelf", "summary", "tally"].map(
					(n) => `  ${n} (Books): no write read on ${n}`,
				),
			);
			expect(lines[at + 6]).toMatch(/^coverage: /);
			expect(code).toBe(0);
			const json = await psytogen("check", dir, "--format", "json");
			const parsed = JSON.parse(json.stdout) as CheckOutput;
			expect(parsed.report.unwritten).toEqual(
				["badge", "feed", "shelf", "summary", "tally"].map((n) => ({
					readModel: n,
					module: "Books",
					tables: [n],
				})),
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("on the writes fixture: exit 1, exactly one facts-mutated deviation, on Ledger from delete", async () => {
		const { code, stdout, stderr } = await psytogen("check", WRITES);
		expect(stderr).toBe("");
		expect(stdout).toBe(
			[
				READ_BY,
				"deviations: 3",
				"  facts-mutated backend/src/modules/Books/books.ts: Ledger is declared facts but the code calls delete on it",
				"  write-misplaced backend/src/modules/Books/books.ts: create on Ledger is made outside the engine; append it in a repository function with stage(…)",
				"  write-misplaced backend/src/modules/Books/books.ts: update on Tally is made outside a repository function; stage it in one: stageStatement((sql) => sql`…`)",
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 0",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"coverage: 3/3 = 1.0000",
				"coverage, opted-out files not counted: 3/3 = 1.0000",
				"",
			].join("\n"),
		);
		expect(code).toBe(1);
		const expected = JSON.parse(
			readFileSync(join(REPO, WRITES, "expected.json"), "utf8"),
		) as { reading: unknown; deviations: unknown };
		const json = await psytogen("check", WRITES, "--format", "json");
		const parsed = JSON.parse(json.stdout) as CheckOutput;
		expect(parsed.report.deviations).toEqual(expected.deviations);
		const {
			sightings: _,
			sessions: __,
			...reading
		} = expected.reading as { sightings: unknown; sessions: unknown };
		expect(parsed.reading).toEqual(reading);
	});

	test("on the writes fixture with Ledger a read model's, so read derived, in a temporary copy: no facts-mutated, exit 1 on its three writes outside their place", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-writes-"));
		try {
			cpSync(join(REPO, WRITES), dir, { recursive: true });
			const declaration = join(dir, "backend", "psytogen.ts");
			const text = readFileSync(declaration, "utf8");
			const flipped = `${text}${LEDGERS}`;
			writeFileSync(declaration, flipped);
			const { code, stdout } = await psytogen("check", dir);
			expect(stdout.split("\n").slice(0, 2)).toEqual([
				READ_BY,
				"deviations: 3",
			]);
			expect(stdout).not.toContain("facts-mutated");
			expect(code).toBe(1);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	describe("a declared exception on the writes fixture, in temporary copies (in settings.exceptions)", () => {
		const BOOKS = "backend/src/modules/Books/books.ts";
		const REASON = "erasure of a ledger entry on request";
		const SETTINGS = '\treader: "fastify-trpc",\n};';
		async function onCopy<T>(
			edit: (text: string) => string,
			body: (dir: string) => Promise<T>,
		): Promise<T> {
			const dir = mkdtempSync(join(tmpdir(), "psytogen-writes-"));
			try {
				cpSync(join(REPO, WRITES), dir, { recursive: true });
				const declaration = join(dir, "backend", "psytogen.ts");
				const text = readFileSync(declaration, "utf8");
				const edited = edit(text);
				expect(edited).not.toBe(text);
				writeFileSync(declaration, edited);
				return await body(dir);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		}
		const withExceptions = (exceptions: string) => (text: string) =>
			text.replace(
				SETTINGS,
				`\treader: "fastify-trpc",\n\texceptions: ${exceptions},\n};`,
			);
		const one = (op: string, file: string, why = REASON) =>
			withExceptions(
				`[{ table: "Ledger", op: ${JSON.stringify(op)}, file: ${JSON.stringify(file)}, why: ${JSON.stringify(why)} }]`,
			);

		test("the exception at the write's op and file: excused writes 1, the two writes outside their place left, exit 1, and the JSON's excused entry by hand", async () => {
			const expected = JSON.parse(
				readFileSync(join(REPO, WRITES, "expected.json"), "utf8"),
			) as { excusedVariant: { deviations: unknown; excused: unknown } };
			await onCopy(one("delete", BOOKS), async (dir) => {
				const { code, stdout, stderr } = await psytogen("check", dir);
				expect(stderr).toBe("");
				expect(stdout).toBe(
					[
						READ_BY,
						"deviations: 2",
						"  write-misplaced backend/src/modules/Books/books.ts: create on Ledger is made outside the engine; append it in a repository function with stage(…)",
						"  write-misplaced backend/src/modules/Books/books.ts: update on Tally is made outside a repository function; stage it in one: stageStatement((sql) => sql`…`)",
						"unresolved: 0",
						"unread text: 0",
						"undeclared in unmanaged code: 0",
						"access unread: 0",
						"imports into unmanaged code: 0",
						"excused writes: 1",
						"writes from unmanaged code: 0",
						"callers written in code: 0",
						"files taking the database client: 0",
						"read models unwritten: 0",
						"coverage: 3/3 = 1.0000",
						"coverage, opted-out files not counted: 3/3 = 1.0000",
						"",
					].join("\n"),
				);
				expect(code).toBe(1);
				const json = await psytogen("check", dir, "--format", "json");
				expect(json.code).toBe(1);
				const parsed = JSON.parse(json.stdout) as CheckOutput;
				expect(parsed.report.deviations).toEqual(
					expected.excusedVariant.deviations,
				);
				expect(parsed.report.excused).toEqual(expected.excusedVariant.excused);
			});
		});

		test("the exception at a file where nothing is written: the write back as facts-mutated, the exception as exception-unused, exit 1", async () => {
			await onCopy(
				one("delete", "backend/src/modules/Books/other.ts"),
				async (dir) => {
					const { code, stdout } = await psytogen("check", dir);
					expect(stdout).toBe(
						[
							READ_BY,
							"deviations: 4",
							"  facts-mutated backend/src/modules/Books/books.ts: Ledger is declared facts but the code calls delete on it",
							"  write-misplaced backend/src/modules/Books/books.ts: create on Ledger is made outside the engine; append it in a repository function with stage(…)",
							"  write-misplaced backend/src/modules/Books/books.ts: update on Tally is made outside a repository function; stage it in one: stageStatement((sql) => sql`…`)",
							"  exception-unused backend/src/modules/Books/other.ts: Ledger declares an exception for delete here, but no such write was read",
							"unresolved: 0",
							"unread text: 0",
							"undeclared in unmanaged code: 0",
							"access unread: 0",
							"imports into unmanaged code: 0",
							"excused writes: 0",
							"writes from unmanaged code: 0",
							"callers written in code: 0",
							"files taking the database client: 0",
							"read models unwritten: 0",
							"coverage: 3/3 = 1.0000",
							"coverage, opted-out files not counted: 3/3 = 1.0000",
							"",
						].join("\n"),
					);
					expect(code).toBe(1);
				},
			);
		});

		test("the exception at the right file for the wrong op: two deviations, the op is matched and not only the file", async () => {
			await onCopy(one("upsert", BOOKS), async (dir) => {
				const { code, stdout } = await psytogen("check", dir);
				expect(stdout).toBe(
					[
						READ_BY,
						"deviations: 4",
						"  exception-unused backend/src/modules/Books/books.ts: Ledger declares an exception for upsert here, but no such write was read",
						"  facts-mutated backend/src/modules/Books/books.ts: Ledger is declared facts but the code calls delete on it",
						"  write-misplaced backend/src/modules/Books/books.ts: create on Ledger is made outside the engine; append it in a repository function with stage(…)",
						"  write-misplaced backend/src/modules/Books/books.ts: update on Tally is made outside a repository function; stage it in one: stageStatement((sql) => sql`…`)",
						"unresolved: 0",
						"unread text: 0",
						"undeclared in unmanaged code: 0",
						"access unread: 0",
						"imports into unmanaged code: 0",
						"excused writes: 0",
						"writes from unmanaged code: 0",
						"callers written in code: 0",
						"files taking the database client: 0",
						"read models unwritten: 0",
						"coverage: 3/3 = 1.0000",
						"coverage, opted-out files not counted: 3/3 = 1.0000",
						"",
					].join("\n"),
				);
				expect(code).toBe(1);
			});
		});

		test("an exception on a derived table is read: the delete outside its read model's projection is excused by it, exit 1 on the two writes left", async () => {
			await onCopy(
				(text) => `${one("delete", BOOKS)(text)}${LEDGERS}`,
				async (dir) => {
					const { code, stdout, stderr } = await psytogen("check", dir);
					expect(stderr).toBe("");
					expect(stdout.split("\n").slice(0, 3)).toEqual([
						READ_BY,
						"deviations: 2",
						"  write-misplaced backend/src/modules/Books/books.ts: create on Ledger is made outside its read model's projection; write it in backend/src/modules/Books/readModels/Ledgers.ts",
					]);
					expect(stdout).toContain("excused writes: 1\n");
					expect(code).toBe(1);
				},
			);
		});

		const bad: [string, (text: string) => string, string][] = [
			[
				"twice at one op and file",
				withExceptions(
					`[{ table: "Ledger", op: "delete", file: "${BOOKS}", why: "one" }, { table: "Ledger", op: "delete", file: "${BOOKS}", why: "two" }]`,
				),
				`psytogen: psytogen.ts: settings.exceptions[1]: table "Ledger" declares a second exception for delete in ${BOOKS}`,
			],
			[
				"for an op no write has",
				one("insert", BOOKS),
				'psytogen: psytogen.ts: settings.exceptions[0].op: expected one of "create", "update", "upsert", "delete", "cascade", got "insert"',
			],
			[
				"with an empty reason",
				one("delete", BOOKS, ""),
				`psytogen: psytogen.ts: settings.exceptions[0].why: table "Ledger": an exception's why is empty; state the reason`,
			],
			[
				"as an empty list",
				withExceptions("[]"),
				"psytogen: psytogen.ts: settings.exceptions: must be a list of { table, op, file, why }, not empty; omit the key instead",
			],
		];
		for (const [name, edit, line] of bad) {
			test(`an exception ${name}: exit 2, one line naming psytogen.ts and the exception`, async () => {
				await onCopy(edit, async (dir) => {
					const { code, stdout, stderr } = await psytogen("check", dir);
					expect(stdout).toBe("");
					oneLine(stderr);
					expect(stderr).toBe(`${line}\n`);
					expect(code).toBe(2);
				});
			});
		}

		test("the page with the exception: the write excused with its reason, the check passing, no marked box, the heading's and the header's counts", async () => {
			await onCopy(one("delete", BOOKS), async (dir) => {
				const { code, stdout } = await psytogen("map", dir, "--format", "html");
				expect(code).toBe(0);
				const check = writtenIn(stdout)?.reads.check as CheckOutput;
				expect(check.report.excused).toEqual([
					expect.objectContaining({ op: "delete", why: REASON }),
				]);
				expect(
					check.report.deviations.filter((d) => d.kind === "facts-mutated"),
				).toEqual([]);
			});
		});
	});

	test("--format json on the deviating fixture exits 1 too", async () => {
		const { code, stdout } = await psytogen(
			"check",
			DEVIATING,
			"--format",
			"json",
		);
		expect(code).toBe(1);
		const parsed = JSON.parse(stdout) as CheckOutput;
		expect(parsed.report.deviations.map((d) => d.kind)).toEqual([
			"forbidden-import",
			"unmanaged-file",
		]);
	});
});

describe("psytogen map", () => {
	const root = join(REPO, CLEAN);

	test("--format json on the clean fixture: the extracted manifest with each module's imports as read from the tree, serialised", async () => {
		const { code, stdout } = await psytogen("map", CLEAN, "--format", "json");
		expect(code).toBe(0);
		const { manifest } = await extract(root);
		const imports = moduleImports(manifest, readTree(root));
		expect(stdout).toBe(
			serialiseManifest({
				...manifest,
				modules: manifest.modules.map((m) => ({
					...m,
					imports: imports[m.name] ?? [],
					takes: {},
				})),
			}),
		);
	});

	test("--format text: renderText of the same, with the report, and nothing after it with no client and no sighted page", async () => {
		const { code, stdout } = await psytogen("map", CLEAN, "--format", "text");
		expect(code).toBe(0);
		const { manifest } = await extract(root);
		const report = check({
			manifest,
			tree: readTree(root),
			sightings: [],
			noReader: true,
		});
		expect(manifest.clients).toEqual([]);
		expect(stdout).toBe(renderText(manifest, report));
	});

	test("--format text with a client and the reader: the render, a blank line, then the site map of the sighted pages", async () => {
		const { code, stdout } = await psytogen(
			"map",
			REF_SHAPED,
			...READER_OPTIONS,
			"--format",
			"text",
		);
		expect(code).toBe(0);
		const { manifest, output } = await runPipeline(join(REPO, REF_SHAPED), {
			service: "backend",
			include: ["backend/src/**/*.ts"],
			external: [],
			reader: "fastify-trpc",
		});
		const render = renderText(manifest, output.report);
		const map = siteMapText(siteMap(manifest, output));
		expect(stdout).toBe(`${render}\n${map}`);
		expect(map.split("\n")).toEqual([
			"client: web  ·  form spa  ·  layer client  ·  path client",
			"└── /                   home  reads: -  tools: -  access: anyone  sighted, not declared  resolved from urls.home() in backend/src/paths/web.ts",
			"    └── /items",
			'        └── /items/:id  item  reads: -  tools: -                  sighted, not declared  resolved from urls.item(":id") in backend/src/paths/web.ts',
			"",
		]);
	});

	test("--around: the slice of the part named as JSON, the tests beside its files among it, its text opening with its id; a name no part holds refused with the nearest and html refused, each exit 2 and one line", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-around-"));
		try {
			cpSync(join(REPO, REF_SHAPED), dir, { recursive: true });
			const test = "backend/src/modules/Orders/services/create.test.ts";
			writeFileSync(join(dir, test), "export {};\n");
			const json = await psytogen(
				"map",
				dir,
				...READER_OPTIONS,
				"--around",
				"Orders.create",
			);
			expect(json.code, json.stderr).toBe(0);
			const { manifest, output } = await runPipeline(dir, {
				service: "backend",
				include: ["backend/src/**/*.ts"],
				external: [],
				reader: "fastify-trpc",
			});
			const found = around(manifest, "Orders.create", output);
			if (!("slice" in found)) throw new Error("Orders.create not found");
			expect(found.slice.files).toContain(
				"backend/src/modules/Orders/services/create.ts",
			);
			expect(json.stdout).toBe(
				canonicalJson({ ...found.slice, tests: [test] }),
			);
			const text = await psytogen(
				"map",
				dir,
				...READER_OPTIONS,
				"--around",
				"service:Orders.create",
				"--format",
				"text",
			);
			expect(text.code).toBe(0);
			expect(text.stdout.split("\n")[0]).toBe("service:Orders.create");
			expect(text.stdout).toContain(`\ntests\n  ${test}\n`);
			const part = await psytogen(
				"map",
				"packages/mapper/fixtures/diagrams",
				"--around",
				"provider:Database",
				"--format",
				"text",
			);
			expect(part.code, part.stderr).toBe(0);
			expect(part.stdout.split("\n").slice(0, 2)).toEqual([
				"provider:Database",
				"  purpose: Opens a connection pool on the database the environment names, which the offers and the worker use.",
			]);
			const none = await psytogen(
				"map",
				dir,
				...READER_OPTIONS,
				"--around",
				"Orders.creat",
			);
			expect(none.code).toBe(2);
			expect(none.stderr).toMatch(
				/^psytogen: map: --around names no part "Orders\.creat"; the nearest: Orders\.create, [^\n]+\n$/,
			);
			const html = await psytogen(
				"map",
				dir,
				"--around",
				"Orders.create",
				"--format",
				"html",
			);
			expect(html).toEqual({
				code: 2,
				stdout: "",
				stderr: "psytogen: --around writes json or text, not html\n",
			});
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("exits 0 on the deviating fixture: a map is a drawing, not a gate", async () => {
		const { code, stdout } = await psytogen(
			"map",
			DEVIATING,
			"--format",
			"text",
		);
		expect(code).toBe(0);
		expect(stdout).toContain("✗ imports-legal");
	});
});

describe("psytogen map --format html", () => {
	test("writes the observatory's page as one file: --out and stdout the same bytes, its data the map's model and the check, no path of this machine in it", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-cli-"));
		try {
			const out = join(dir, "page.html");
			const result = await psytogen(
				"map",
				DEVIATING,
				"--format",
				"html",
				"--out",
				out,
			);
			expect(result).toEqual({ code: 0, stdout: "", stderr: "" });
			const page = readFileSync(out, "utf8");
			const piped = await psytogen("map", DEVIATING, "--format", "html");
			expect(piped).toEqual({ code: 0, stdout: page, stderr: "" });
			const { manifest, output } = await runPipeline(join(REPO, DEVIATING));
			const written = writtenIn(page);
			expect(written?.by).toBe("map");
			expect(written?.project).toBe(manifest.service.name);
			expect(written?.model.cards.length).toBeGreaterThan(0);
			expect(written?.reads.check).toEqual(JSON.parse(JSON.stringify(output)));
			expect(page).not.toContain(REPO);
			expect(page).not.toContain(homedir());
			expect(page).not.toMatch(/<script [^>]*src=|<link /);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a page map writes holds the evals' reads Evals asks, each case's every page, and no run, root or home directory", async () => {
		const { code, stdout } = await psytogen(
			"map",
			"packages/mapper/fixtures/diagrams",
			"--format",
			"html",
		);
		expect(code).toBe(0);
		const reads = writtenIn(stdout)?.reads;
		expect(reads?.evals).toMatchObject({
			evals: [{ name: "Order.fulfil", runFiles: 0 }],
		});
		expect(reads?.["eval?case=recorded&name=Order.fulfil"]).toMatchObject({
			history: { case: "recorded", read: { count: 6, next: null } },
		});
		expect(stdout).not.toContain(REPO);
		expect(stdout).not.toContain(homedir());
	});

	test("Psytogen's own page is at most 800,000 bytes, draws Evals and holds no screen or act only a server answers", async () => {
		const { code, stdout } = await psytogen(
			"map",
			"packages/cli",
			"--format",
			"html",
		);
		expect(code).toBe(0);
		expect(Buffer.byteLength(stdout)).toBeLessThanOrEqual(800_000);
		const script = stdout.slice(stdout.lastIndexOf('<script type="module">'));
		expect(script.length).toBeGreaterThan(100_000);
		expect(script).toContain("eval-results");
		for (const [screen, marker] of [
			["instance-screen", "fact-payload"],
			["instances-screen", "a party's id"],
			["flows-screen", "fd-here-word"],
			["case-act", "the case's name"],
			["eval-acts", "Accept this run as the committed result"],
		]) {
			const source = readFileSync(
				join(REPO, "packages/observatory/src/app", `${screen}.tsx`),
				"utf8",
			);
			expect(source, screen).toContain(`"${marker}"`);
			expect(script, screen).not.toContain(marker);
		}
	}, 60_000);
});

describe("help", () => {
	test("every line of every help, the short one, add's, each command's usage and whole reference and each topic's, is within 80 columns", async () => {
		const topics = topicNames();
		for (const argv of [
			["--help"],
			["add", "--help"],
			...COMMANDS.map((entry) => [...entry.name.split("."), "--help"]),
			...COMMANDS.map((entry) => [...entry.name.split("."), "--help", "--all"]),
			...topics.map((topic) => [topic, "--help"]),
		]) {
			const { code, stdout } = await psytogen(...argv);
			expect(code, argv.join(" ")).toBe(0);
			for (const line of stdout.split("\n")) {
				expect(
					[...line].length,
					`${argv.join(" ")}: ${line}`,
				).toBeLessThanOrEqual(80);
			}
		}
	});

	test("add flow --help --all names the start's, follow's and signal's refusals and a tool of their name, and exit-codes --help add flow's exit code (by key)", async () => {
		const flow = await psytogen("add", "flow", "--help", "--all");
		expect(flow.code).toBe(0);
		expect(flow.stdout.replace(/\s+/g, " ")).toContain(
			"Refused, writing nothing, when the flow's alias in its module's registration.ts (the router key and the flow's name capitalised) is imported there from another file, as Rebuild.totals after the snapshot read model Rebuild.totals; when backend/src/wiring/worker/registrations.ts holds no single anchor; when the router holds a <name>Start, <name>Follow, <name>Signal or <name>List key, or surfaces.ts or flows.ts their declarations, and there is no flows/<name>.ts (\"<file> already holds <key>, and there is no flows/<name>.ts; add flow did not write it\"); when a declaration of the flow's, getSurface or followSurface names another thing or states a field the map reads; and when the MCP server's surfaces.ts holds an MCP tool of that name (<key>_<name>StartTool, <key>_<name>FollowTool, <key>_<name>SignalTool, <key>_<name>ListTool). With flows/<name>.ts there, each piece present is left alone, whatever its text, and each absent is added; the module's get and follow, present, are the module's, never refused.",
		);
		const codes = await psytogen("exit-codes", "--help");
		expect(codes.code).toBe(0);
		expect(codes.stdout.replace(/\s+/g, " ")).toContain(
			"add flow: a refused flow name, a module not added or with no entity, a start, follow or signal key or declaration with no flow file, a declaration naming another thing or stating a field the map reads, a tool of a start's, follow's or signal's name, a taken alias",
		);
	});

	const HELD: [string[], string[]][] = [
		[
			["--help"],
			[
				"check",
				"map",
				"diff",
				"<ref-a> <ref-b>",
				"trace <flow id>",
				"history <flow id>",
				"eval <Module>.<eval>",
				"--change",
				"--accept",
				"view [root] [--port <n>]",
				"--database",
				"--format",
				"--help",
				"new <name>",
				"resume <flow id>",
				"mcp",
				"add <kind>",
				"psytogen add --help",
				"module, entity, service, gateway, surface, client, page, ways-of-working,",
				"read-model",
			],
		],
		[
			["add", "--help"],
			[
				"add module <Name> [root]",
				"add entity <Module> [root]",
				"add surface <Module>.<name>",
				"--binding",
				"add client <name> --kind <form> --base </p> [root]",
				"--kind",
				"spa",
				"ssr",
				"add page <name>",
				"--path",
				"--reads <Entity>",
				"--tools <name>",
				"--render <r>",
				"--access",
				"add ways-of-working [root]",
				"add flow <Module>.<name> [--start-only] [--on <kind>] [root]",
				"add eval <Module>.<flow> [root]",
				"add read-model <Module>.<name>",
				"--from <Entity>",
				"--kept inline|after|on-read|snapshot",
				"--tables <t>",
			],
		],
		[
			["check", "--help", "--all"],
			[
				"check",
				"--service",
				"--include",
				"--external",
				"--reader",
				"--format",
				"--out",
				"--help",
				"fastify-trpc",
				"default",
				"settings",
			],
		],
		[
			["map", "-h", "--all"],
			["map", "html", "--around <name>"],
		],
		[
			["diff", "--help", "--all"],
			["diff", "<ref-a> <ref-b>", ":worktree", "html"],
		],
		[
			["trace", "--help", "--all"],
			[
				"trace <flow id>",
				"--database",
				"otlp",
				".env, the working directory re-based as check's.",
			],
		],
		[["history", "--help", "--all"], ["history <flow id>"]],
		[
			["versions", "--help", "--all"],
			["as trace, the root's .env read where the project has"],
		],
		[
			["eval", "--help", "--all"],
			[
				"eval <Module>.<eval>",
				"--change",
				"--accept",
				".psytogen/evals/",
				"vitest.evals.config.ts",
			],
		],
		[
			["view", "--help", "--all"],
			[
				"view [root] [--port <n>]",
				"the port on 127.0.0.1",
				"opens the page once",
				"layoutProblems",
			],
		],
		[
			["new", "--help", "--all"],
			[
				"new <name>",
				"--dir",
				"--psytogen <directory>",
				"--no-auth",
				"--client",
				"--harness",
				"claude | agents | gemini | copilot",
				"<!-- psytogen:runtime -->",
			],
		],
		[["add", "module", "--help", "--all"], ["add module <Name> [root]"]],
		[
			["add", "surface", "--help", "--all"],
			[
				"add surface <Module>.<name>",
				"--binding",
				"--kind",
				"subscription",
				"--method",
				"--path",
				"--access",
				"--offers",
				"--flow",
				"mcp",
				"agent",
				"@modelcontextprotocol/server@2.3.1",
			],
		],
		[
			["add", "client", "--help", "--all"],
			[
				"add client <name> --kind <form> --base </p> [root]",
				"spa",
				"ssr",
				"React Router's framework mode",
				"backend/src/wiring/clients/<name>/",
			],
		],
		[
			["add", "page", "--help", "--all"],
			[
				"add page <name>",
				"add page:",
				"--reads <Entity>",
				"--tools <name>",
				"--render <r>",
				"// psytogen:prerender",
				"// psytogen:guarded-page-routes",
				"src/routes.test.tsx",
				"--client <name>",
				"{/* psytogen:page-routes */}",
			],
		],
		[
			["add", "ways-of-working", "--help", "--all"],
			["add ways-of-working [root]"],
		],
		[
			["add", "flow", "--help", "--all"],
			[
				"add flow <Module>.<name> [--start-only] [--on <kind>] [root]",
				"@psytogen/flow at the version the project holds",
				"at most 26",
				"backend/src/modules/Journal/",
				"<name>Start",
				"<name>Follow",
				"defineFlow",
				"// psytogen:flow-declarations",
				"fenced",
				"run_failed",
				"SWEEP_INTERVAL",
				"alias",
			],
		],
		[
			["add", "eval", "--help", "--all"],
			[
				"add eval <Module>.<flow> [root]",
				"add eval:",
				"vitest.evals.config.ts",
			],
		],
		[
			["add", "read-model", "--help", "--all"],
			[
				"add read-model <Module>.<name>",
				"add read-model:",
				"at least 3 and at most 18",
				"--from <Entity>",
				"--kept inline|after|on-read|snapshot",
				"--tables <t>",
				"// psytogen:module-tables",
			],
		],
		[
			["exit-codes", "--help"],
			["Exit codes", "--render absent for ssr"],
		],
	];
	for (const [argv, words] of HELD) {
		test(`psytogen ${argv.join(" ")} names its command's words and options, exit 0`, async () => {
			const { code, stdout, stderr } = await psytogen(...argv);
			expect(code).toBe(0);
			expect(stderr).toBe("");
			for (const word of words) {
				expect(stdout, word).toContain(word);
			}
		});
	}
});

describe("exit 2, with one line on stderr", () => {
	const cases: [string, string[], string][] = [
		["no command", [], "no command"],
		["an unknown command", ["nonsense"], 'unknown command "nonsense"'],
		["an unknown option", ["check", CLEAN, "--colour"], "--colour"],
		["an option missing its value", ["check", CLEAN, "--service"], "--service"],
		["a bad --format", ["check", CLEAN, "--format", "yaml"], "--format"],
		["a bad --reader", ["check", CLEAN, "--reader", "rails"], "--reader"],
		[
			"a missing psytogen.ts under a named service",
			["check", CLEAN, "--service", "nowhere"],
			"packages/cli/fixtures/clean: no nowhere/psytogen.ts",
		],
		[
			"several psytogen.ts under the root, each named",
			["check", "packages/cli/fixtures"],
			"several psytogen.ts under packages/cli/fixtures: clean/psytogen.ts, deviating/psytogen.ts; name one with --service",
		],
		[
			"--format on view",
			["view", CLEAN, "--format", "html"],
			"--format does not apply to view; it applies to check, map, diff, drift, trace, versions, resume, migrate, refold, reprice and plan",
		],
		["two roots for view", ["view", CLEAN, "x"], 'unexpected argument "x"'],
	];
	for (const [name, argv, says] of cases) {
		test(name, async () => {
			const { code, stdout, stderr } = await psytogen(...argv);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toContain(says);
			expect(stderr).not.toContain(REPO);
		});
	}
});

describe("no psytogen.ts at the root or in a directory under it", () => {
	test("on an empty directory: exit 2, one line naming the search", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-cli-"));
		try {
			const { code, stdout, stderr } = await psytogen("check", dir);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			expect(stderr).toBe(
				`psytogen: no psytogen.ts at ${dir} or in a directory under it\n`,
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a directory holding two projects, each with backend/psytogen.ts: check and map say where the declarations lie one level further and what to do, choosing neither, exit 2; node_modules is passed over at both levels", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-cli-"));
		try {
			for (const path of [
				"b/backend",
				"a/backend",
				"node_modules/x",
				"a/node_modules",
			]) {
				mkdirSync(join(dir, path), { recursive: true });
				writeFileSync(join(dir, path, "psytogen.ts"), "");
			}
			const line = `psytogen: no psytogen.ts at ${dir} or in a directory under it; found a/backend/psytogen.ts, b/backend/psytogen.ts: run it from that project's root, or name the root\n`;
			for (const command of ["check", "map"]) {
				const { code, stdout, stderr } = await psytogen(command, dir);
				expect([command, code, stdout, stderr]).toEqual([command, 2, "", line]);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("psytogen --version", () => {
	const PACKAGE = join(REPO, "packages/cli");
	const IN_CHECKOUT = existsSync(join(REPO, ".git"));

	test.skipIf(!IN_CHECKOUT)(
		"in this checkout: psytogen 0.0.0 (checkout <short commit>), the commit git names for HEAD, exit 0, nothing on stderr",
		async () => {
			const commit = checkoutCommit(PACKAGE);
			expect(commit).toMatch(/^[0-9a-f]{7,}$/);
			const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
				cwd: REPO,
				encoding: "utf8",
			}).stdout.trim();
			expect(commit).toBe(head);
			expect(await psytogen("--version")).toEqual({
				code: 0,
				stdout: `psytogen 0.0.0 (checkout ${commit})\n`,
				stderr: "",
			});
			const version = JSON.parse(
				readFileSync(join(PACKAGE, "package.json"), "utf8"),
			) as { version: string };
			expect(version.version).toBe("0.0.0");
		},
	);

	test("an install of more than one build is one line naming each package of another build or none, with its version; one build, and a command line with no build, are no line", () => {
		const cli = { name: "@psytogen/cli", version: "0.0.2", build: "b2" };
		const of = (name: string, version: string, build?: string) => ({
			name,
			version,
			build,
		});
		expect(
			mixedInstall(cli, [
				of("@psytogen/flow", "0.0.2", "b2"),
				of("@psytogen/generator", "0.0.2", "b2"),
			]),
		).toBeUndefined();
		expect(
			mixedInstall(cli, [
				of("@psytogen/flow", "0.0.2", "b2"),
				of("@psytogen/generator", "0.0.1"),
				of("@psytogen/observatory", "0.0.2", "b1"),
			]),
		).toBe(
			"node_modules holds more than one build of Psytogen: @psytogen/generator 0.0.1, @psytogen/observatory 0.0.2 are not of the build of @psytogen/cli 0.0.2; remove node_modules, then pnpm install",
		);
		expect(mixedInstall(cli, [of("@psytogen/generator", "0.0.2", "b1")])).toBe(
			"node_modules holds more than one build of Psytogen: @psytogen/generator 0.0.2 is not of the build of @psytogen/cli 0.0.2; remove node_modules, then pnpm install",
		);
		expect(
			mixedInstall(of("@psytogen/cli", "0.0.0"), [
				of("@psytogen/generator", "0.0.2", "b1"),
			]),
		).toBeUndefined();
	});

	test("a copy of the package outside any checkout names no commit: psytogen 0.0.0", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-version-"));
		try {
			cpSync(join(PACKAGE, "package.json"), join(dir, "package.json"));
			expect(checkoutCommit(dir)).toBeUndefined();
			expect(versionLine("0.0.0", undefined)).toBe("psytogen 0.0.0");
			expect(versionLine("0.0.0", "abc1234")).toBe(
				"psytogen 0.0.0 (checkout abc1234)",
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a directory of the checkout whose package.json git does not track names no commit", () => {
		const dir = join(REPO, "node_modules", ".psytogen-version-test");
		mkdirSync(dir, { recursive: true });
		try {
			cpSync(join(PACKAGE, "package.json"), join(dir, "package.json"));
			expect(checkoutCommit(dir)).toBeUndefined();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("with a command it is refused, exit 2; with --help the help wins", async () => {
		expect(await psytogen("--version", "check")).toEqual({
			code: 2,
			stdout: "",
			stderr: "psytogen: --version takes no command\n",
		});
		for (const argv of [
			["--help", "--version"],
			["-h", "--version"],
		]) {
			const helped = await psytogen(...argv);
			expect(helped.code).toBe(0);
			expect(helped.stdout).toBe((await psytogen("--help")).stdout);
		}
	});
});

describe("run from inside the service", () => {
	const SERVER = join(REPO, REF_SHAPED, "backend");
	const SUMMARY = [
		READ_BY,
		...REF_DEVIATIONS,
		"unresolved: 0",
		...REF_UNREAD,
		"undeclared in unmanaged code: 10",
		...REF_ACCESS,
		"imports into unmanaged code: 3",
		"excused writes: 0",
		"writes from unmanaged code: 0",
		"callers written in code: 0",
		"files taking the database client: 0",
		"read models unwritten: 0",
		"coverage: 10/29 = 0.3448",
		"coverage, opted-out files not counted: 10/29 = 0.3448",
		"",
	].join("\n");

	test("check . and check with no root, from the reader's fixture's backend/: exit 1 (its two undeclared pages and its noted relation), the summary the root gives", async () => {
		const fromRoot = await psytogenIn(join(REPO, REF_SHAPED), "check", ".");
		expect(fromRoot).toEqual({ code: 1, stdout: SUMMARY, stderr: "" });
		expect(await psytogenIn(SERVER, "check", ".")).toEqual(fromRoot);
		expect(await psytogenIn(SERVER, "check")).toEqual(fromRoot);
	});

	test("map --format html --out, from backend/: the same page, byte for byte, as from the root", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-cli-"));
		try {
			const out = join(dir, "page.html");
			const argv = ["map", ".", "--format", "html", "--out", out];
			expect(await psytogenIn(join(REPO, REF_SHAPED), ...argv)).toEqual({
				code: 0,
				stdout: "",
				stderr: "",
			});
			const fromRoot = readFileSync(out, "utf8");
			rmSync(out);
			expect(await psytogenIn(SERVER, ...argv)).toEqual({
				code: 0,
				stdout: "",
				stderr: "",
			});
			expect(readFileSync(out, "utf8")).toBe(fromRoot);
			expect(fromRoot).toContain("backend/src/modules/");
			expect(fromRoot).not.toContain("backend/backend/");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("names that do not agree: exit 2, one line, the sentence and the clause", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-cli-"));
		try {
			mkdirSync(join(dir, "other"));
			writeFileSync(
				join(dir, "other/psytogen.ts"),
				'export const service = { name: "o", path: "backend" };\n',
			);
			const { code, stdout, stderr } = await psytogenIn(
				join(dir, "other"),
				"check",
				".",
			);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			expect(stderr).toBe(
				'psytogen: psytogen.ts: the declared service.path "backend" is not the service option ""; run it from the project root, the directory holding backend\n',
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("--out", () => {
	test("writes the file, leaves stdout empty, and is deterministic", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-cli-"));
		try {
			const a = join(dir, "a.json");
			const b = join(dir, "b.json");
			const first = await psytogen(
				"check",
				DEVIATING,
				"--format",
				"json",
				"--out",
				a,
			);
			const second = await psytogen(
				"check",
				DEVIATING,
				"--format",
				"json",
				"--out",
				b,
			);
			expect(first).toEqual({ code: 1, stdout: "", stderr: "" });
			expect(second).toEqual({ code: 1, stdout: "", stderr: "" });
			const written = readFileSync(a, "utf8");
			expect(written).toBe(readFileSync(b, "utf8"));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("a reader that finds no server", () => {
	test("psytogen check exits 2 with one line naming the path and the service's path", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-no-server-"));
		try {
			mkdirSync(join(dir, "api", "lib"), { recursive: true });
			writeFileSync(
				join(dir, "api", "psytogen.ts"),
				'export const service = { name: "s", path: "api" };\nexport const settings = { reader: "fastify-trpc" };\n',
			);
			const { code, stdout, stderr } = await psytogen("check", dir);
			expect(code).toBe(2);
			expect(stdout).toBe("");
			oneLine(stderr);
			expect(stderr).toBe(
				`psytogen: the reader fastify-trpc found no server at api/src; the service's path is "api"\n`,
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("Prisma's schema folder in place of the schema file: check and map exit 2 with one line naming both, no deviation list", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-schema-folder-"));
		try {
			mkdirSync(join(dir, "api", "src"), { recursive: true });
			mkdirSync(join(dir, "api", "prisma", "schema"), { recursive: true });
			writeFileSync(
				join(dir, "api", "psytogen.ts"),
				'export const service = { name: "s", path: "api" };\nexport const settings = { reader: "fastify-trpc" };\n',
			);
			writeFileSync(join(dir, "api", "src", "app.ts"), "export {};\n");
			writeFileSync(
				join(dir, "api", "prisma", "schema", "main.prisma"),
				"model Order {\n  id String @id\n}\n",
			);
			for (const command of ["check", "map"]) {
				const { code, stdout, stderr } = await psytogen(command, dir);
				expect(code, command).toBe(2);
				expect(stdout, command).toBe("");
				oneLine(stderr);
				expect(stderr, command).toBe(
					"psytogen: the reader fastify-trpc reads one schema file, api/prisma/schema.prisma; it found the folder api/prisma/schema\n",
				);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("a declared name that names nothing", () => {
	const BAD = "packages/mapper/fixtures/bad-references";
	const NAMES = [
		{
			file: "backend/psytogen.ts",
			bad: '\nexport const orders = {\n\tkind: "table",\n\tname: "orders",\n\tstore: "main",\n\tderived: false,\n\trelations: [{ to: "customer", cardinality: "1-n" }],\n};\n',
			mended: "",
			line: 'backend/psytogen.ts: export "orders": kind "table" is no kind a declaration file declares; the kinds are layer, module, entity, surface, page, client, store, readmodel, flow, eval',
		},
		{
			file: "backend/src/modules/Order/module.ts",
			bad: 'pages: ["Checkout"]',
			mended: 'pages: ["Home"]',
			line: 'backend/src/modules/Order/module.ts: module "Order": pages[0]: "Checkout" names no page',
		},
	];

	function mended(dir: string, kept?: (typeof NAMES)[number]): void {
		cpSync(join(REPO, BAD), dir, { recursive: true });
		for (const name of NAMES) {
			if (name === kept) continue;
			const path = join(dir, name.file);
			const text = readFileSync(path, "utf8");
			expect(text.split(name.bad)).toHaveLength(2);
			writeFileSync(path, text.replace(name.bad, name.mended));
		}
	}

	test("check (text, --format json, --reader fastify-trpc) and map (json, text, html) each exit 2, stdout empty, one line naming the first bad name at its file", async () => {
		for (const argv of [
			["check", BAD, "--service", "backend"],
			["check", BAD, "--service", "backend", "--format", "json"],
			["check", BAD, "--service", "backend", "--reader", "fastify-trpc"],
			["map", BAD, "--service", "backend", "--format", "json"],
			["map", BAD, "--service", "backend", "--format", "text"],
			["map", BAD, "--service", "backend", "--format", "html"],
		]) {
			const { code, stdout, stderr } = await psytogen(...argv);
			expect([argv.join(" "), code, stdout, stderr]).toEqual([
				argv.join(" "),
				2,
				"",
				`psytogen: ${NAMES[0]?.line}\n`,
			]);
		}
	});

	test.each(NAMES.map((name) => [name.line, name] as const))(
		"each bad name left alone is its own line at its own file: %s",
		async (_, kept) => {
			const dir = mkdtempSync(join(tmpdir(), "psytogen-bad-references-"));
			try {
				mended(dir, kept);
				const { code, stdout, stderr } = await psytogen(
					"check",
					dir,
					"--service",
					"backend",
				);
				expect([code, stdout, stderr]).toEqual([
					2,
					"",
					`psytogen: ${kept.line}\n`,
				]);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	);

	test("the two mended: check exits 0 with deviations: 0, and map writes the manifest; with a reader that looks for the schema, which is absent, each table name is table-not-found, exit 1", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-bad-references-"));
		try {
			mended(dir);
			const checked = await psytogen("check", dir, "--service", "backend");
			expect([checked.code, checked.stderr]).toEqual([0, ""]);
			expect(checked.stdout.split("\n").slice(0, 2)).toEqual([
				READ_BY_NONE,
				"deviations: 0",
			]);
			const read = await psytogen(
				"check",
				dir,
				"--service",
				"backend",
				"--reader",
				"fastify-trpc",
			);
			expect([read.code, read.stderr]).toEqual([1, ""]);
			expect(read.stdout.split("\n").slice(0, 4)).toEqual([
				READ_BY,
				"deviations: 2",
				"  table-not-found backend/src/modules/Order/entities.ts: order is named as a table but no model of the schema is it",
				"  table-not-found backend/src/modules/Order/module.ts: orders is named as a table but no model of the schema is it",
			]);
			const mapped = await psytogen(
				"map",
				dir,
				"--service",
				"backend",
				"--format",
				"json",
			);
			expect([mapped.code, mapped.stderr]).toEqual([0, ""]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("a name declared twice", () => {
	test("the duplicate-names fixture: check (text, --format json) and map --format json each exit 2, stdout empty, one line naming the second module's file", async () => {
		const FIXTURE = "packages/mapper/fixtures/duplicate-names";
		for (const argv of [
			["check", FIXTURE, "--service", "backend"],
			["check", FIXTURE, "--service", "backend", "--format", "json"],
			["map", FIXTURE, "--service", "backend", "--format", "json"],
		]) {
			const { code, stdout, stderr } = await psytogen(...argv);
			expect([argv.join(" "), code, stdout, stderr]).toEqual([
				argv.join(" "),
				2,
				"",
				'psytogen: backend/src/modules/Orders/module.ts: module "Order": name: duplicate module name "Order"\n',
			]);
		}
	});
});

describe("fields the code states are read", () => {
	const FACTS = "packages/mapper/fixtures/facts";
	const EVALS = "packages/mapper/fixtures/evals";
	const DECLARED: Record<string, string> = {
		cli: '"mapper", "generator", "flow", "observatory"',
		flow: "",
		generator: '"mapper"',
		mapper: "",
		model: '"flow"',
		observatory: '"mapper"',
		runtime: '"flow"',
	};

	test("a scratch copy of Psytogen's declarations with the seven imports lines restored: check and map of its packages/cli print the six-count line, exit 2, stdout empty", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-pre-brief-root-"));
		const mapper = new URL("../../mapper/dist/index.js", import.meta.url).href;
		const copy = (file: string, edit: (text: string) => string = (t) => t) => {
			const text = readFileSync(join(REPO, file), "utf8").replace(
				'from "@psytogen/mapper"',
				`from "${mapper}"`,
			);
			mkdirSync(dirname(join(dir, file)), { recursive: true });
			writeFileSync(join(dir, file), edit(text));
		};
		try {
			copy("packages/cli/psytogen.ts");
			for (const [name, imports] of Object.entries(DECLARED)) {
				copy(`packages/${name}/src/module.ts`, (t) =>
					t.replace(/(\n\tlayer: "\w+",\n)/, `$1\timports: [${imports}],\n`),
				);
			}
			const line =
				'psytogen: packages/cli/src/module.ts: module "cli": imports is read from the code, never declared; remove it\n';
			const service = join(dir, "packages/cli");
			for (const argv of [
				["check", service],
				["map", service, "--format", "json"],
			]) {
				const { code, stdout, stderr } = await psytogen(...argv);
				expect([argv[0], code, stdout, stderr]).toEqual([argv[0], 2, "", line]);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("the facts fixture: check reads Stock's facts.ts as one line of unread text, exit 0; map's manifest holds Order's facts read and Stock's absent; with --reader none both absent and no unread text", async () => {
		const checked = await psytogen("check", FACTS, "--service", "backend");
		expect([checked.code, checked.stderr]).toEqual([0, ""]);
		expect(checked.stdout).toContain("deviations: 0\n");
		expect(checked.stdout).toContain(
			'unread text: 1\n  backend/src/modules/Stock/facts.ts: Fact is not Schema.Union([Schema.Struct({ type: Schema.Literal("<kind>"), … })]): Fact = z.union([Counted])\n',
		);
		const factsOf = (stdout: string) => {
			const parsed = JSON.parse(stdout) as Manifest;
			return parsed.modules.map((m) => [m.name, m.entities[0]?.facts]);
		};
		const mapped = await psytogen(
			"map",
			FACTS,
			"--service",
			"backend",
			"--format",
			"json",
		);
		expect(mapped.code).toBe(0);
		const id = [{ name: "id", type: "Schema.String" }];
		expect(factsOf(mapped.stdout)).toEqual([
			[
				"Order",
				[
					{ name: "OrderPlaced", fields: id },
					{ name: "OrderShipped", fields: id },
				],
			],
			["Stock", undefined],
		]);
		const none = ["--service", "backend", "--reader", "none"];
		const bare = await psytogen("check", FACTS, ...none);
		expect(bare.code).toBe(0);
		expect(bare.stdout).toContain("unread text: 0\n");
		const unread = await psytogen("map", FACTS, ...none, "--format", "json");
		expect(factsOf(unread.stdout)).toEqual([
			["Order", undefined],
			["Stock", undefined],
		]);
	});

	test("an eval file whose changes lack none, on a scratch copy of the evals fixture: check and map print one line at that eval file, exit 2, stdout empty", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-evals-none-"));
		try {
			cpSync(join(REPO, EVALS), dir, { recursive: true });
			const file = join(
				dir,
				"backend/src/modules/Order/evals/fulfil/fulfil.eval.ts",
			);
			const text = readFileSync(file, "utf8");
			expect(text.split("\tnone: () =>")).toHaveLength(2);
			writeFileSync(file, text.replace("\tnone: () =>", "\tfast: () =>"));
			const line =
				'psytogen: backend/src/modules/Order/evals/fulfil/fulfil.eval.ts: eval "fulfil": changes: eval "fulfil" lists no change "none", the flow as recorded\n';
			for (const argv of [
				["check", dir, "--service", "backend"],
				["map", dir, "--service", "backend", "--format", "json"],
			]) {
				const { code, stdout, stderr } = await psytogen(...argv);
				expect([argv[0], code, stdout, stderr]).toEqual([argv[0], 2, "", line]);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("the reader, by the settings or the flag", () => {
	const FIXTURE = "packages/mapper/fixtures/commands";

	test("the flag overrides the settings: the fixture commands, whose settings state fastify-trpc, under --reader none reads nothing, unread text 0", async () => {
		const none = await psytogen("check", FIXTURE, "--reader", "none");
		expect(none.code).toBe(0);
		expect(none.stdout.startsWith(`${READ_BY_NONE}\n`)).toBe(true);
		expect(none.stdout).toContain("\nunread text: 0\n");
	});

	test("a reader no list names is refused, naming the two: as the flag, and as a copy's settings.reader", async () => {
		const flag = await psytogen("check", FIXTURE, "--reader", "nope");
		expect(flag.code).toBe(2);
		expect(flag.stderr).toBe(
			'psytogen: --reader must be one of none, fastify-trpc, got "nope"\n',
		);
		const dir = mkdtempSync(join(tmpdir(), "psytogen-reader-"));
		try {
			cpSync(join(REPO, FIXTURE), dir, { recursive: true });
			const file = join(dir, "psytogen.ts");
			const text = readFileSync(file, "utf8");
			expect(text.split('reader: "fastify-trpc"')).toHaveLength(2);
			writeFileSync(
				file,
				text.replace('reader: "fastify-trpc"', 'reader: "packages"'),
			);
			const settings = await psytogen("check", dir);
			expect(settings.code).toBe(2);
			oneLine(settings.stderr);
			expect(settings.stderr).toContain('reader?: "none" | "fastify-trpc";');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("templates", () => {
	const TEMPLATES = "packages/mapper/fixtures/templates";
	const ON = [TEMPLATES, "--service", "backend"];
	const NO_CALL =
		'a template is export const <name> = template({ name: "<name>", slots: Schema.Struct({ … }), text: "…" }), in its directory <templates root>/<name>/: no call';
	const TAIL = [
		"undeclared in unmanaged code: 0",
		"access unread: 0",
		"imports into unmanaged code: 0",
		"excused writes: 0",
		"writes from unmanaged code: 0",
		"callers written in code: 0",
		"files taking the database client: 0",
		"read models unwritten: 0",
		"coverage: 1/1 = 1.0000",
		"coverage, opted-out files not counted: 1/1 = 1.0000",
		"",
	];

	test("check on the fixture: invoice and receipt, read in place, call no template(…), each one line of unread text naming the form beside the README's, no deviation, exit 0; with the reader none, nothing compared and nothing read, exit 0", async () => {
		const { code, stdout, stderr } = await psytogen("check", ...ON);
		expect(stderr).toBe("");
		expect(code).toBe(0);
		expect(stdout).toBe(
			[
				READ_BY,
				"deviations: 0",
				"unresolved: 0",
				"unread text: 3",
				"  backend/src/modules/Mail/templates/README.md: a file directly under a templates root belongs to no template",
				`  backend/src/modules/Mail/templates/invoice: ${NO_CALL}`,
				`  backend/src/modules/Mail/templates/receipt: ${NO_CALL}`,
				...TAIL,
			].join("\n"),
		);
		const none = await psytogen("check", ...ON, "--reader", "none");
		expect(none.code).toBe(0);
		expect(none.stdout).toBe(
			[
				READ_BY_NONE,
				"deviations: 0",
				"unresolved: 0",
				"unread text: 0",
				...TAIL,
			].join("\n"),
		);
	});

	test("map on the fixture: the Modules row's templates column invoice and receipt with their files and slots, ✓ templates-declared; the manifest's receipt read with its files, hash and slots; with the reader none, no template and no templates column", async () => {
		const row = (text: string) =>
			text
				.split("\n")
				.find((l) => l.startsWith("Mail "))
				?.split(" | ")
				.map((c) => c.trim());
		const header = (text: string) =>
			text
				.split("\n")
				.find((l) => l.startsWith("module "))
				?.split(" | ")
				.map((c) => c.trim());
		const text = await psytogen("map", ...ON, "--format", "text");
		expect(text.code).toBe(0);
		expect(header(text.stdout)?.slice(-2)).toEqual(["templates", "checks"]);
		expect(row(text.stdout)?.slice(-2)).toEqual([
			"invoice (1 file; slots none), receipt (3 files; slots order)",
			"✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✓ templates-declared",
		]);
		const json = await psytogen("map", ...ON, "--format", "json");
		const mail = JSON.parse(json.stdout).modules[0];
		expect(mail.templates.map((t: { name: string }) => t.name)).toEqual([
			"invoice",
			"receipt",
		]);
		expect(Object.keys(mail.templates[1].files).sort()).toEqual([
			"body.md",
			"parts/footer.md",
			"subject.txt",
		]);
		expect(mail.templates[1].hash).toBe(
			"a83fe59841642f2c3c2aadc16071b9e78cf548f4b6fa1b098b94f373fdce5b30",
		);
		expect(mail.templates[1].slots).toEqual(["order"]);
		expect("importedBy" in mail.templates[1]).toBe(false);
		const none = await psytogen(
			"map",
			...ON,
			"--format",
			"text",
			"--reader",
			"none",
		);
		expect(header(none.stdout)).not.toContain("templates");
		expect(row(none.stdout)?.at(-1)).toBe(
			"✓ declared, ✓ files-covered, ✓ imports-legal, · surfaces-declared, · facts-not-mutated",
		);
	});
});

describe("the command registry", () => {
	const NAMES = COMMANDS.map((c) => c.name);
	const FIXTURE = "packages/mapper/fixtures/commands";

	test("the help's command lines, from Usage: to Topics:, each read up to its first word starting with <, [ or -, equal the registry's names in order, the add commands one line, add, and end after versions", async () => {
		const { code, stdout } = await psytogen("--help");
		expect(code).toBe(0);
		const block = stdout.slice(
			stdout.indexOf("\nUsage:\n"),
			stdout.indexOf("\nTopics:\n"),
		);
		const named = block
			.split("\n")
			.filter((line) => line.startsWith("  psytogen "))
			.map((line) => {
				const words: string[] = [];
				for (const word of line.trim().split(/\s+/).slice(1)) {
					if (/^[<[-]/.test(word)) break;
					words.push(word);
				}
				return words.join(".");
			})
			.filter((name) => name !== "");
		expect(named).toEqual([
			...NAMES.filter((name) => !name.startsWith("add.")),
			"add",
		]);
		expect(NAMES.indexOf("end")).toBe(NAMES.indexOf("versions") + 1);
	});

	test("add's usage line names the add forms, as a set equal to the registry's add.* names", async () => {
		const { code, stderr } = await psytogen("add");
		expect(code).toBe(2);
		const usage = stderr.slice(stderr.indexOf("psytogen add module"));
		const forms = usage
			.trimEnd()
			.split(" | ")
			.map((part) => `add.${part.split(" ")[2]}`);
		expect([...forms].sort()).toEqual(
			NAMES.filter((n) => n.startsWith("add.")).sort(),
		);
	});

	test("check on the fixture commands: exit 0, no deviation, no unread text, coverage 5/5", async () => {
		const { code, stdout, stderr } = await psytogen("check", FIXTURE);
		expect(stderr).toBe("");
		expect(code).toBe(0);
		expect(stdout).toBe(
			[
				READ_BY,
				"deviations: 0",
				"unresolved: 0",
				"unread text: 0",
				"undeclared in unmanaged code: 0",
				"access unread: 0",
				"imports into unmanaged code: 0",
				"excused writes: 0",
				"writes from unmanaged code: 0",
				"callers written in code: 0",
				"files taking the database client: 0",
				"read models unwritten: 0",
				"coverage: 5/5 = 1.0000",
				"coverage, opted-out files not counted: 5/5 = 1.0000",
				"",
			].join("\n"),
		);
	});

	test("map --format json on the fixture commands: the module's commands, each an entry of its registry with its needs as read; the module.ts declares none", async () => {
		const { code, stdout } = await psytogen("map", FIXTURE, "--format", "json");
		expect(code).toBe(0);
		const manifest = JSON.parse(stdout) as Manifest;
		const [ops] = manifest.modules;
		expect(ops?.commands?.map((c) => [c.name, c.module, c.needs])).toEqual([
			["copy", "ops", []],
			["dump", "ops", ["DUMP_URL", "TOKEN"]],
			["report.write", "ops", ["REPORT_DIR"]],
			["serve", "ops", []],
			["stray", "ops", []],
		]);
	});
});

describe("ports", () => {
	const PORTS = "packages/mapper/fixtures/ports";
	const ON = [PORTS, "--service", "backend"];
	const TAIL = [
		"undeclared in unmanaged code: 0",
		"access unread: 0",
		"imports into unmanaged code: 0",
		"excused writes: 0",
		"writes from unmanaged code: 0",
		"callers written in code: 0",
		"files taking the database client: 0",
		"read models unwritten: 0",
		"coverage: 10/10 = 1.0000",
		"coverage, opted-out files not counted: 10/10 = 1.0000",
		"",
	];

	test("check on the fixture: the card adapter, an adapter of Payments no file runs through paymentsPort.contract, one deviation at its own file, exit 1; the JSON names it as the text does", async () => {
		const { code, stdout, stderr } = await psytogen("check", ...ON);
		expect(stderr).toBe("");
		expect(code).toBe(1);
		expect(stdout).toBe(
			[
				READ_BY,
				"deviations: 1",
				"  adapter-uncontracted backend/src/modules/Shop/adapters/payments/card/index.ts: card (Shop) is an adapter of Payments, but no file read runs it through paymentsPort.contract",
				"unresolved: 0",
				"unread text: 0",
				...TAIL,
			].join("\n"),
		);
		const json = await psytogen("check", ...ON, "--format", "json");
		expect(json.code).toBe(1);
		expect(JSON.parse(json.stdout).report.deviations).toEqual([
			{
				kind: "adapter-uncontracted",
				port: "Payments",
				contract: "paymentsPort.contract",
				adapter: "card",
				module: "Shop",
				file: "backend/src/modules/Shop/adapters/payments/card/index.ts",
			},
		]);
	});

	test("with the reader none: nothing read and nothing compared, exit 0; no port is declared, so the text map and the page draw none", async () => {
		const none = await psytogen("check", ...ON, "--reader", "none");
		expect(none.code).toBe(0);
		expect(none.stdout).toBe(
			[
				READ_BY_NONE,
				"deviations: 0",
				"unresolved: 0",
				"unread text: 0",
				...TAIL,
			].join("\n"),
		);
		const text = await psytogen(
			"map",
			...ON,
			"--format",
			"text",
			"--reader",
			"none",
		);
		expect(text.code).toBe(0);
		expect(text.stdout).toContain(
			"| ✓ declared, ✓ files-covered, ✓ imports-legal, · surfaces-declared, · facts-not-mutated\n",
		);
		expect(text.stdout).not.toContain("Payments");
		const html = await psytogen(
			"map",
			...ON,
			"--format",
			"html",
			"--reader",
			"none",
		);
		expect(html.code).toBe(0);
		expect(html.stdout).not.toContain("Payments");
	});

	test("map on the fixture: the manifest holds both ports as read; the text map its ports column, ✗ ports-contracted and the Ports table; the page a ports column, each port opening into its adapters", async () => {
		const S = "backend/src/modules/Shop";
		const json = await psytogen("map", ...ON, "--format", "json");
		expect(json.code).toBe(0);
		const manifest = JSON.parse(json.stdout);
		const adapter = (port: string, name: string, runs: boolean) => ({
			name,
			module: "Shop",
			file: `${S}/adapters/${port}/${name}/index.ts`,
			runs: runs ? [`${S}/adapters/${port}/${name}/index.test.ts`] : [],
			packages: [],
		});
		const port = (name: string, member: string, adapters: unknown[]) => ({
			kind: "port",
			name,
			module: "Shop",
			contract: `${name.toLowerCase()}Port.contract`,
			file: `${S}/ports/${name.toLowerCase()}.ts`,
			adapters,
			members: [member],
		});
		expect(manifest.modules[0].ports).toEqual([
			port("Mailer", "send", [
				adapter("mailer", "console", true),
				adapter("mailer", "quiet", true),
			]),
			port("Payments", "charge", [
				adapter("payments", "card", false),
				adapter("payments", "fake", true),
			]),
		]);
		const text = await psytogen("map", ...ON, "--format", "text");
		expect(text.code).toBe(0);
		expect(text.stdout).toContain(
			"Mailer (2 adapters), Payments (2 adapters · 1 uncontracted) | ✓ declared, ✓ files-covered, ✓ imports-legal, ✓ surfaces-declared, ✓ facts-not-mutated, ✗ ports-contracted",
		);
		expect(text.stdout).toContain("\nPorts\nport ");
		expect(text.stdout).toContain(
			"card (Shop) ✗, fake (Shop) ✓     | ✗ ports-contracted",
		);
		const html = await psytogen("map", ...ON, "--format", "html");
		expect(html.code).toBe(0);
		expect(
			writtenIn(html.stdout)
				?.model.cards.filter((c) => c.kind === "port")
				.map((c) => c.name)
				.sort(),
		).toEqual(["Mailer", "Payments"]);
	});
});
