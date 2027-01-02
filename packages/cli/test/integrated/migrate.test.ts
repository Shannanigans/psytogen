import { spawn, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	exclusive,
	flow,
	migration,
	type NewFact,
	type PostgresStore,
	postgresStore,
	runFlow,
	StoreError,
	step,
	waitFor,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { afterAll, beforeAll, expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { ROWS_PAGE } from "../../src/journal-rows.js";
import { flowMigrated, migrateCode, migrateText } from "../../src/migrate.js";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const FLOW = "Order.fulfil";
const FLOW_FILE = "backend/src/modules/Order/flows/fulfil.ts";
const COMMAND_MS = 30_000;
const CASE_MS = 120_000;

const NEW_BODY = `import { flow, migration, step } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";

export const NAME = "${FLOW}";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		(input, { waitFor }) =>
			Effect.gen(function* () {
				if (input.id === "bad") throw new Error("no order bad");
				yield* step("create", Effect.succeed({ result: "made" }));
				yield* step("check", Effect.succeed({ result: "checked" }));
				yield* waitFor("approve");
			}),
		{
			version: "2",
			input: Input,
			waits: { approve: { answer: "anyone" }, retry: { answer: "anyone" } },
			migrations: { "1": migration() },
		},
	);
`;

const first = flow(
	FLOW,
	() =>
		Effect.gen(function* () {
			yield* step("create", Effect.succeed({ result: "made" }));
			yield* step("price", Effect.succeed({ result: 1 }));
			yield* waitFor("approve");
		}),
	{
		version: "1",
		input: Schema.Struct({ id: Schema.String }),
		waits: { approve: { answer: "anyone" } },
	},
);

let scratch = "";
let project = "";
let generated = "";

beforeAll(() => {
	scratch = realpathSync(mkdtempSync(join(tmpdir(), "psytogen-migrate-")));
	project = join(scratch, "shop");
	const release = packRelease(join(scratch, "release"));
	const temporary = join(scratch, "tmp");
	mkdirSync(temporary);
	const ran = (cwd: string, command: string, args: readonly string[]) => {
		const { status, stdout, stderr } = spawnSync(command, args, {
			cwd,
			encoding: "utf8",
			timeout: command === "pnpm" ? CASE_MS : COMMAND_MS,
			env: { ...process.env, TMPDIR: temporary, NO_COLOR: "1" },
		});
		expect([args.join(" "), status], `${stdout}${stderr}`).toEqual([
			args.join(" "),
			0,
		]);
	};
	ran(scratch, process.execPath, [
		...[CLI, "new", "shop", "--dir", "shop"],
		...["--psytogen", release],
	]);
	for (const words of ["module Order", "entity Order", `flow ${FLOW}`]) {
		ran(project, process.execPath, [CLI, "add", ...words.split(" ")]);
	}
	generated = readFileSync(join(project, FLOW_FILE), "utf8");
	writeFileSync(join(project, FLOW_FILE), NEW_BODY);
	ran(project, "pnpm", ["install", "--prefer-offline"]);
}, CASE_MS);

afterAll(() => {
	if (scratch !== "") rmSync(scratch, { recursive: true, force: true });
}, 60_000);

const psytogen = (
	...argv: string[]
): Promise<{ code: number | null; stdout: string; stderr: string }> =>
	new Promise((resolve, reject) => {
		const child = spawn(join(project, "node_modules/.bin/psytogen"), argv, {
			cwd: project,
			env: { ...process.env, NO_COLOR: "1" },
			stdio: ["ignore", "pipe", "pipe"],
			timeout: COMMAND_MS,
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (text) => {
			stdout += text;
		});
		child.stderr.on("data", (text) => {
			stderr += text;
		});
		child.once("error", reject);
		child.once("close", (code) => resolve({ code, stdout, stderr }));
	});

const migrate = (...argv: string[]) => psytogen("migrate", ...argv);

const withStore = <A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
): Promise<A> =>
	Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));

const id = (name: string) => `${FLOW}:${name}`;

const waiting = (url: string, names: readonly string[]) =>
	withStore(url, (store) =>
		Effect.gen(function* () {
			yield* store.setup;
			for (const name of names) {
				yield* Effect.exit(
					runFlow(first, {
						store,
						id: id(name),
						input: { id: name },
						worker: "w",
					}),
				);
			}
		}),
	);

const begun = (name: string, version: string, ...facts: NewFact[]) => ({
	entityId: id(name),
	facts: [
		{ type: "flow_started", flow: FLOW, input: { id: name }, version },
		...facts,
	],
	after: 0,
});

const everyFact = (url: string) =>
	withStore(
		url,
		(store) => store.sql`SELECT entity_id, seq, payload::text FROM facts
			ORDER BY entity_id, seq`,
	);

const freePort = () =>
	new Promise<number>((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as AddressInfo;
			server.close(() => resolve(port));
		});
	});

const line = (name: string, said: string) =>
	`${said} ${id(name)} from version "1" to "2" as ${id(name)}#2: carries create, price; first asks for step check; not reached: step price`;

test(
	"a database an older release migrated, an index of this one's not there: every command that reads the journal refuses it in the same words, a flow it does not hold too",
	async () => {
		await withTestDatabase(async (url) => {
			await waiting(url, ["a"]);
			await withStore(url, (store) => store.sql`DROP INDEX instances_over`);
			const before = await everyFact(url);
			for (const words of [
				["versions"],
				["trace", id("a")],
				["history", id("a")],
				["history", id("none")],
				["history", id("none"), "--out", "none.json"],
				["migrate", FLOW],
				["migrate", id("a"), "--apply"],
				["end", id("a"), "--reason", "over"],
				["resume", id("a")],
				["refold"],
				["refold", "--apply"],
			]) {
				const { code, stdout, stderr } = await psytogen(
					...words,
					...["--database", url],
				);
				expect([words, code, stdout]).toEqual([words, 2, ""]);
				expect(stderr).toMatch(
					new RegExp(
						`^psytogen: ${words[0]}: cannot read the journal: the database is not migrated to this release \\(instances index instances_over: .* expected, none found\\); next: migrate it, in a generated project with pnpm --filter ./backend db:deploy, or name another database with --database\n$`,
					),
				);
			}
			expect(await everyFact(url)).toEqual(before);
		});
	},
	CASE_MS,
);

test(
	"a flow's older instances, more than a page: shown, nothing is written; applied, each opens at the new version; run again, there is none; one that failed is named last, never crossed; a row deleted among them is told by refold and written with --apply alone, no fact with it",
	async () => {
		await withTestDatabase(async (url) => {
			const names = Array.from(
				{ length: ROWS_PAGE + 3 },
				(_, at) => `o${String(at).padStart(3, "0")}`,
			);
			await waiting(url, names);
			await withStore(url, (store) =>
				store.append([
					begun("new", "2"),
					...["1", "2"].map((version) =>
						begun(`failed${version}`, version, {
							type: "flow_failed",
							error: "no",
						}),
					),
				]),
			);
			const failed = `not among them, 1 of ${FLOW}'s instances failed at another version: version "1", ${id("failed1")}; next: migrate each by its id, psytogen migrate <flow id>`;
			const before = await everyFact(url);
			const of = `${names.length} of ${FLOW}'s open instances of another version than "2"`;

			const dry = await migrate(FLOW, "--database", url);
			expect(dry).toEqual({
				code: 0,
				stdout: `${[...names.map((name) => line(name, "would migrate")), `would migrate ${of}; nothing written, --apply migrates them`, failed].join("\n")}\n`,
				stderr: "",
			});
			expect(await everyFact(url)).toEqual(before);

			const by = ["--by", "user:ops"];
			expect(await migrate(FLOW, "--apply", ...by, "--database", url)).toEqual({
				code: 0,
				stdout: `${[...names.map((name) => line(name, "migrated")), `migrated ${of}`, failed].join("\n")}\n`,
				stderr: "",
			});
			await withStore(url, (store) =>
				Effect.gen(function* () {
					for (const name of names) {
						const [start, ...rest] = yield* store.load(`${id(name)}#2`);
						expect(start?.payload).toMatchObject({ version: "2" });
						expect(rest).toEqual([]);
						expect((yield* store.load(id(name))).at(-1)?.payload).toEqual({
							type: "flow_closed",
							to: `${id(name)}#2`,
							by: "user:ops",
							reason: 'migrated from version "1" to "2"',
						});
					}
				}),
			);

			const after = await everyFact(url);
			await withStore(
				url,
				(store) =>
					store.sql`DELETE FROM instances WHERE id = ${id("new")}::text`,
			);
			for (const [words, code, said] of [
				[
					["refold"],
					1,
					/would be written.*\n.*corrected: 0; nothing written.*\n.*corrected: 0\n$/,
				],
				[
					["refold", "--apply"],
					0,
					/ · written.*\n.*corrected: 1\n.*corrected: 0\n$/,
				],
				[
					["refold"],
					0,
					/^instances read: \d+ · rows wrong: 0 · corrected: 0\ncost rows read: 0 · wrong: 0 · corrected: 0\n$/,
				],
			] as const) {
				const ran = await psytogen(...words, "--database", url);
				expect([ran.code, ran.stderr]).toEqual([code, ""]);
				expect(ran.stdout).toMatch(said);
			}
			expect(await migrate(FLOW, "--apply", "--database", url)).toEqual({
				code: 0,
				stdout: `migrated 0 of ${FLOW}'s open instances of another version than "2": there is none\n${failed}\n`,
				stderr: "",
			});
			expect(await everyFact(url)).toEqual(after);
		});
	},
	CASE_MS,
);

test(
	"an instance refused is a line saying why: of a flow the rest are migrated, exit 1; named alone, exit 2, nothing written",
	async () => {
		await withTestDatabase(async (url) => {
			await waiting(url, ["bad", "good", "busy"]);
			await withStore(url, (store) =>
				store.append([
					begun("odd", "0"),
					begun("ended", "1", {
						type: "flow_failed",
						error: "ended: no",
						reason: "no",
					}),
				]),
			);
			const refusals = {
				bad: `${id("bad")} is not migrated: the body failed: no order bad; it carries create, price; not reached: step create, step price; next: correct the migration or the new body`,
				busy: `${id("busy")} is not migrated: it is running now; next: migrate it again`,
				odd: `${id("odd")} is not migrated: ${FLOW} states no migration from version "0" to "2"; next: declare migrations["0"]`,
				ended: `${id("ended")} is not migrated: it was ended for good, ended: no`,
			};
			const said = (name: keyof typeof refusals) =>
				`psytogen: migrate: ${refusals[name]}\n`;
			const alone = async (name: string, ...argv: string[]) =>
				migrate(id(name), "--apply", ...argv, "--database", url);

			await withStore(url, (store) =>
				exclusive(
					store.sql,
					id("busy"),
					Effect.promise(async () => {
						const before = await everyFact(url);
						for (const name of ["bad", "busy", "odd", "ended"] as const) {
							expect(await alone(name)).toEqual({
								code: 2,
								stdout: "",
								stderr: said(name),
							});
						}
						expect(await alone("good", "--before", "nowhere")).toEqual({
							code: 2,
							stdout: "",
							stderr: `psytogen: migrate: ${id("good")} is not migrated: it holds no step, wait or guard named "nowhere": it has not reached it, or knows it by no such name; next: migrate it without before, or give before a name its journal holds\n`,
						});
						expect(await everyFact(url)).toEqual(before);

						const all = await migrate(FLOW, "--apply", "--database", url);
						expect(all.code).toBe(1);
						expect(all.stdout).toBe(
							`${line("good", "migrated")}\nmigrated 1 of ${FLOW}'s open instances of another version than "2"; 3 not migrated\n`,
						);
						expect(all.stderr.split("\n").sort()).toEqual(
							["", ...[said("bad"), said("busy"), said("odd")]]
								.map((each) => each.trimEnd())
								.sort(),
						);
					}),
				),
			);
			expect(await alone("busy", "--before", "price")).toEqual({
				code: 0,
				stdout: `migrated ${id("busy")} from version "1" to "2" as ${id("busy")}#2: carries create; first asks for step check; runs again price where version "2" has it\n`,
				stderr: "",
			});
		});
	},
	CASE_MS,
);

test(
	"the observatory's server runs the project's commands in processes of their own: what they answer agrees with the act that follows, and the journal says who asked",
	async () => {
		await withTestDatabase(async (url) => {
			await waiting(url, ["a", "b", "bad"]);
			const view = spawn(
				join(project, "node_modules/.bin/psytogen"),
				[
					...["view", "--port", String(await freePort())],
					...["--database", url, "--by", "user:ops"],
				],
				{ cwd: project, stdio: ["ignore", "pipe", "inherit"] },
			);
			try {
				const opened = await new Promise<URL>((resolve, reject) => {
					let said = "";
					view.once("error", reject);
					view.once("close", () => reject(new Error(said)));
					view.stdout.on("data", (text) => {
						said += text;
						const [address] = /http:\/\/\S+/.exec(said) ?? [];
						if (address !== undefined && said.includes("Ctrl-C"))
							resolve(new URL(address));
					});
				});
				const at = opened.origin;
				const headers = {
					cookie: `psytogen-view-${opened.port}=${opened.searchParams.get("token")}`,
				};
				// biome-ignore lint/suspicious/noExplicitAny: a read's JSON
				const read = async (path: string): Promise<any> =>
					(await fetch(`${at}/api/shop/${path}`, { headers })).json();
				const act = async (name: string, body: object) =>
					(
						await fetch(`${at}/api/shop/act/${name}`, {
							method: "POST",
							body: JSON.stringify(body),
							headers: {
								...headers,
								"content-type": "application/json",
								origin: at,
								"sec-fetch-site": "same-origin",
							},
						})
					).status;
				const ended = async () => {
					await expect
						.poll(async () => (await read("acting")).state, {
							timeout: COMMAND_MS,
							interval: 200,
						})
						.toBe("ended");
					return read("acting");
				};
				const before = await everyFact(url);
				const dry = await read(`migrate?target=${FLOW}`);
				expect(dry).toMatchObject({
					state: "read",
					read: {
						code: 1,
						count: 2,
						refused: 1,
						data: { applied: false, flows: [{ flow: FLOW, version: "2" }] },
					},
				});
				expect((await read("versions")).read.data.flows).toMatchObject([
					{ flow: FLOW, versions: [{ version: "1", open: 3 }] },
				]);
				expect((await read("plan")).read).toMatchObject({
					code: 1,
					data: { verdict: "stops" },
				});
				expect((await read("reprice")).read).toMatchObject({
					count: 0,
					data: { applied: false, read: 0 },
				});
				expect((await read("drift")).read.data.changed).toContain(FLOW_FILE);
				expect((await read("deploy")).read).toEqual({
					last: null,
					pause: null,
					servers: null,
				});
				expect(await everyFact(url)).toEqual(before);

				expect(await act("migrate", { target: FLOW, shown: "2" })).toBe(202);
				expect(await ended()).toMatchObject({
					done: 2,
					refused: 1,
					by: "user:ops",
					data: { applied: true },
				});
				await withStore(url, (store) =>
					Effect.gen(function* () {
						expect((yield* store.load(id("a"))).at(-1)?.payload).toMatchObject({
							type: "flow_closed",
							by: "user:ops",
						});
						yield* store.sql`DELETE FROM instances WHERE id = ${id("bad")}::text`;
					}),
				);
				expect((await read("refold")).read).toMatchObject({
					code: 1,
					count: 1,
					data: { corrected: 0 },
				});
				expect(await act("refold", { shown: "1" })).toBe(202);
				expect(await ended()).toMatchObject({ act: "refold", done: 1 });
				expect((await read("refold")).read.count).toBe(0);
			} finally {
				view.kill("SIGTERM");
				if (view.exitCode === null && view.signalCode === null)
					await new Promise((resolve) => view.once("close", resolve));
			}
		});
	},
	CASE_MS,
);

test("a journal that cannot be read stops a flow's run once one was tried: what was migrated is said, exit 1, the password in no line", async () => {
	await withTestDatabase(async (url) => {
		await waiting(url, ["a", "b", "c"]);
		const second = flow(FLOW, () => waitFor("approve"), {
			version: "2",
			input: Schema.Struct({ id: Schema.String }),
			waits: { approve: { answer: "anyone" } },
			migrations: { "1": migration() },
		});
		const secret = new URL(url);
		secret.password = "hunter2";
		const answer = await Effect.runPromise(
			flowMigrated(
				FLOW,
				{ apply: true },
				secret.toString(),
				{ flowOf: async () => second, standing: [] },
				() =>
					Effect.map(postgresStore(url), (store) => ({
						...store,
						load: (entity, bounds) =>
							entity === id("b")
								? Effect.fail(
										new StoreError({ cause: new Error("no, hunter2") }),
									)
								: store.load(entity, bounds),
					})),
			),
		);
		const { stdout, stderr } = migrateText(answer, true);
		expect(migrateCode(answer)).toBe(1);
		expect(stdout).toMatch(
			/^migrated Order\.fulfil:a .*\nmigrated 1 of Order\.fulfil's open instances of another version than "2"; stopped, the rest not read\n$/,
		);
		expect(stderr).toMatch(
			/^psytogen: migrate: cannot read the journal: .*\n$/,
		);
		expect(stderr).not.toContain("hunter2");
	});
});

test(
	"a deploy's plan: clear where a migration carries every open instance, tried or, the journal's own migration still to come, only stated; exit 1 where the flow is not read, for a version none is stated from, unless it is left waiting, for a fact this code cannot read, and, told again once the database is migrated, for one the migration refuses; nothing written",
	async () => {
		await withTestDatabase(async (url) => {
			const plan = (...argv: string[]) =>
				psytogen("plan", "--database", url, ...argv);
			const empty = await plan();
			expect([empty.code, empty.stderr]).toEqual([0, ""]);
			expect(empty.stdout).toContain(" and ");
			await waiting(url, ["a", "b"]);
			const before = await everyFact(url);
			const line = `  ${FLOW} · version 1 to 2 · 2 open, `;
			const unread = await plan();
			expect(unread.code).toBe(1);
			expect(unread.stdout).toContain("this code's version not read");
			writeFileSync(
				join(project, FLOW_FILE),
				generated.replace('version: "1"', 'version: "2"'),
			);
			expect(
				(await psytogen("add", "migration", FLOW, "--from", "1")).code,
			).toBe(0);
			const carried = await plan();
			expect([carried.code, carried.stderr]).toEqual([0, ""]);
			expect(carried.stdout).toContain(`${line}each carried by a migration`);
			expect(await everyFact(url)).toEqual(before);

			await withStore(url, (store) => store.append([begun("odd", "0")]));
			const stopped = await plan();
			expect(stopped.code).toBe(1);
			expect(stopped.stdout).toContain(
				`3 open, 1 not carried: no migration stated from version 0; next: psytogen add migration ${FLOW} --from 0`,
			);
			expect(stopped.stdout).not.toContain(id("odd"));
			const left = await plan("--leave-waiting", FLOW);
			expect([left.code, left.stderr]).toEqual([0, ""]);
			expect(left.stdout).toContain(`left waiting: ${FLOW}`);
			const mistyped = await plan("--leave-waiting", "Order.fulfill");
			expect([mistyped.code, mistyped.stdout]).toEqual([2, ""]);
			expect(mistyped.stderr).toContain(
				"--leave-waiting Order.fulfill: neither this code nor an open instance names such a flow",
			);

			const unheld = await plan("--stay-paused", "1_none");
			expect([unheld.code, unheld.stdout]).toEqual([2, ""]);
			expect(unheld.stderr).toContain("--stay-paused 1_none: this code has no");

			const index = await withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`DELETE FROM instances WHERE id = ${id("odd")}::text`;
					yield* store.append([
						{
							entityId: id("refused"),
							facts: [
								{ type: "flow_started", flow: FLOW, input: {}, version: "1" },
							],
							after: 0,
						},
					]);
					const [held] = yield* store.sql<{
						readonly indexdef: string;
					}>`SELECT indexdef FROM pg_indexes WHERE indexname = 'instances_over'`;
					yield* store.sql`DROP INDEX instances_over`;
					return held?.indexdef ?? "";
				}),
			);
			const stated = await plan();
			expect([stated.code, stated.stderr]).toEqual([0, ""]);
			expect(stated.stdout).toContain("3 open, a migration with no transform");
			expect(stated.stdout).toContain(
				`plan: nothing stops it yet, ${FLOW} not tried`,
			);
			await withStore(url, (store) => store.sql.unsafe(index));
			const every = await psytogen("migrate", "--every", "--database", url);
			expect(every.code).toBe(1);
			expect(every.stdout).toContain(`would migrate 2 of ${FLOW}'s open`);
			expect(every.stdout).not.toContain("none refused");
			const leaving = await psytogen(
				...["migrate", "--every", "--leave-waiting", FLOW, "--database", url],
			);
			expect(leaving.code).toBe(0);
			expect(leaving.stderr).toBe(every.stderr);
			expect(leaving.stdout).toContain(
				`none refused but those left waiting: ${FLOW}`,
			);
			const again = await plan();
			expect(again.code).toBe(1);
			expect(again.stdout).toContain(
				"3 open, 1 not carried: the migration stated refuses it",
			);

			await withStore(url, (store) =>
				store.append([
					{
						entityId: "order:late",
						facts: [{ type: "OrderCreated" }],
						after: 0,
						versions: { OrderCreated: 2 },
					},
				]),
			);
			const late = await plan("--leave-waiting", FLOW);
			expect(late.code).toBe(1);
			expect(late.stdout).toContain(
				"facts this code cannot read: Order.OrderCreated at version 2",
			);
			expect((await psytogen("versions", "--database", url)).code).toBe(1);
		});
	},
	CASE_MS,
);

test(
	"a flow changed with its version the same stops the plan while an instance is open at it, compared with what the last deploy that ended well kept, until its version is raised or that change is named safe",
	async () => {
		await withTestDatabase(async (url) => {
			const code = join(project, FLOW_FILE);
			const plan = (...argv: string[]) =>
				psytogen("plan", "--database", url, ...argv);
			const deploy = (...argv: string[]) =>
				spawnSync(
					process.execPath,
					[
						...["backend/deploy/pause.ts", "run", "sh", "-ec"],
						`node backend/deploy/pause.ts pause\nnode_modules/.bin/psytogen plan ${argv.join(" ")} >&2`,
					],
					{
						cwd: project,
						encoding: "utf8",
						timeout: COMMAND_MS,
						env: { ...process.env, DATABASE_URL: url, NO_COLOR: "1" },
					},
				);
			const added = ["add", "deploy", "--target", "railway"];
			expect((await psytogen(...added)).code).toBe(0);
			await waiting(url, ["a"]);
			writeFileSync(code, generated);
			const first = await plan();
			expect(first.code).toBe(0);
			expect(first.stdout).toContain("flows not compared");
			expect(first.stdout).toContain("\nhost: Railway · runs the steps");
			const begun = deploy();
			expect([begun.status, begun.stdout]).toEqual([
				0,
				expect.stringContaining("the steps are done"),
			]);

			writeFileSync(
				code,
				generated.replace(
					"{ id: input.id }, roleOf",
					"{ id: input.id.trim() }, roleOf",
				),
			);
			expect((await plan()).stdout).not.toMatch(/flows (changed|not compared)/);

			const changed = generated.replace(/\t*yield\* wait\("pause".*\n/, "");
			expect(changed).not.toBe(generated);
			writeFileSync(code, changed);
			expect(deploy().status).toBe(1);
			const stopped = await plan();
			expect([stopped.code, stopped.stderr]).toEqual([1, ""]);
			expect(stopped.stdout).toContain(
				`  ${FLOW} · version 1 · 1 open · no longer: timer pause · wait("pause", deps.pause); next: raise its version`,
			);
			const change = stopped.stdout.match(/--safe-change (\S+)/)?.[1] ?? "";
			const safe = await plan("--safe-change", change);
			expect([safe.code, safe.stderr]).toEqual([0, ""]);

			writeFileSync(code, changed.replace('version: "1"', 'version: "2"'));
			const raised = await plan();
			expect(raised.stdout).not.toContain("flows changed");
			expect(raised.stdout).toContain("no migration stated from version 1");

			writeFileSync(code, changed);
			expect(deploy("--safe-change", change).status).toBe(0);
			const after = await plan();
			expect(after.code).toBe(0);
			expect(after.stdout).not.toContain("flows changed");
		});
	},
	CASE_MS,
);
