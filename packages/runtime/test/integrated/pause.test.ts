import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { postgresStore } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.js";
import { deployCommand } from "../../src/deploy.js";
import {
	type DeployStanding,
	deployStanding,
	REPLACED_WITHIN,
	serversOf,
	stepsNamed,
} from "../../src/deploys.js";
import {
	databasePause,
	endSteps,
	keepTurn,
	makeDeploys,
	moveDeploy,
	takeTurn,
} from "../../src/pause.js";

test("a deploy has its turn alone, pauses each server until it is over, and one that lapsed, failed or was ended pauses nobody once no step of it is at work, a lapsed one failed from the next turn on", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { sql } = yield* postgresStore(url);
					const server = databasePause(sql, new URL("file:///none/"));
					const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
					expect(yield* server.ask(undefined)).toBeUndefined();
					yield* makeDeploys(sql);
					expect(yield* takeTurn(sql, a, "a")).toBeUndefined();
					expect(yield* takeTurn(sql, b, "b")).toBe("a");
					expect(yield* server.ask(undefined)).toBeUndefined();
					expect(yield* moveDeploy(sql, "done", a)).toEqual([]);
					expect(yield* moveDeploy(sql, "paused", a)).toEqual(["a"]);
					expect(yield* server.ask(undefined)).toMatchObject({ id: a });
					expect(yield* serversOf(sql, a)).toEqual({
						heard: 1,
						busy: 1,
						silent: 0,
					});
					yield* server.ask(a);
					expect(yield* serversOf(sql, a)).toEqual({
						heard: 1,
						busy: 0,
						silent: 0,
					});
					expect(yield* moveDeploy(sql, "done", a)).toEqual(["a"]);
					expect(yield* server.ask(a)).toMatchObject({ id: a });
					expect(yield* takeTurn(sql, b, "b")).toBeUndefined();
					expect(yield* moveDeploy(sql, "paused", b)).toEqual(["b"]);
					expect(yield* moveDeploy(sql, "failed", b)).toEqual(["b"]);
					expect(yield* server.ask(a)).toMatchObject({ id: a });
					expect(yield* moveDeploy(sql, "ended", undefined)).toEqual(["a"]);
					expect(yield* server.ask(a)).toBeUndefined();
					const c = crypto.randomUUID();
					const e = crypto.randomUUID();
					yield* takeTurn(sql, e, "e");
					yield* moveDeploy(sql, "paused", e);
					yield* moveDeploy(sql, "done", e);
					expect(yield* server.ask(undefined)).toMatchObject({ id: e });
					yield* sql`UPDATE psytogen_deploy.deploys SET until = until - ${REPLACED_WITHIN / 1000} * interval '1 second' WHERE id = ${e}::uuid`;
					expect(yield* server.ask(undefined)).toBeUndefined();
					yield* takeTurn(sql, c, "c");
					yield* moveDeploy(sql, "paused", c);
					yield* sql`UPDATE psytogen_deploy.deploys SET until = clock_timestamp() WHERE id = ${c}::uuid`;
					expect(yield* server.ask(undefined)).toBeUndefined();
					expect(yield* keepTurn(sql, c)).toBe(false);
					yield* Effect.scoped(
						Effect.gen(function* () {
							const step = yield* postgresStore(
								`${url}?application_name=${stepsNamed(c)}`,
							);
							yield* step.sql`SELECT 1`;
							expect(yield* server.ask(undefined)).toMatchObject({ id: c });
							expect(yield* takeTurn(sql, a, "a")).toBe("c");
							expect(yield* endSteps(sql, c)).toBeGreaterThan(0);
						}),
					);
					yield* Effect.sleep(200);
					expect(yield* server.ask(undefined)).toBeUndefined();
					expect(
						yield* takeTurn(sql, crypto.randomUUID(), "f"),
					).toBeUndefined();
					expect(
						yield* sql`SELECT state FROM psytogen_deploy.deploys WHERE id = ${c}::uuid`,
					).toEqual([{ state: "failed" }]);
				}),
			),
		),
	);
});

const migrationsOf = (...names: string[]) => {
	const at = mkdtempSync(join(tmpdir(), "psytogen-pause-"));
	for (const name of names) {
		mkdirSync(join(at, name));
		writeFileSync(join(at, name, "migration.sql"), "");
	}
	return { at, url: pathToFileURL(`${at}/`) };
};

test("a server whose code lacks the migration a deploy named stays paused once the database holds it, begun since too and where a later step failed, until the operator ends it or a later deploy pauses naming none", async () => {
	const older = migrationsOf("1_a");
	const newer = migrationsOf("1_a", "2_b");
	try {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const { sql } = yield* postgresStore(url);
						const old = databasePause(sql, older.url);
						const next = databasePause(sql, newer.url);
						const lapse = sql`UPDATE psytogen_deploy.deploys SET until = clock_timestamp(),
							moved = moved - interval '1 day'`;
						const deploy = (
							named: string | undefined,
							...to: ("paused" | "done" | "failed")[]
						) =>
							Effect.gen(function* () {
								const id = crypto.randomUUID();
								expect(yield* takeTurn(sql, id, id, named)).toBeUndefined();
								for (const state of to) yield* moveDeploy(sql, state, id);
								yield* lapse;
								return id;
							});
						yield* makeDeploys(sql);
						yield* deploy("2_b", "paused", "failed");
						expect(yield* old.ask(undefined)).toBeUndefined();
						yield* sql`CREATE TABLE IF NOT EXISTS _prisma_migrations
							(migration_name text, finished_at timestamptz, rolled_back_at timestamptz)`;
						yield* sql`INSERT INTO _prisma_migrations (migration_name) VALUES ('2_b')`;
						expect(yield* old.ask(undefined)).toBeUndefined();
						yield* sql`UPDATE _prisma_migrations SET finished_at = now() WHERE migration_name = '2_b'`;
						expect(yield* old.ask(undefined)).toMatchObject({ without: "2_b" });
						expect(yield* next.ask(undefined)).toBeUndefined();
						expect(yield* moveDeploy(sql, "ended", undefined)).toHaveLength(1);
						expect(yield* old.ask(undefined)).toBeUndefined();

						const held = yield* deploy("2_b", "paused", "done");
						expect(yield* old.ask(undefined)).toMatchObject({ id: held });
						yield* deploy(undefined, "failed");
						expect(yield* old.ask(undefined)).toMatchObject({ id: held });
						yield* deploy(undefined, "paused", "done");
						expect(yield* old.ask(undefined)).toBeUndefined();
						expect(yield* moveDeploy(sql, "ended", undefined)).toEqual([]);
					}),
				),
			),
		);
	} finally {
		rmSync(older.at, { recursive: true });
		rmSync(newer.at, { recursive: true });
	}
});

test("a project's first deploy that pauses at once still pauses a server that has not yet asked since the tables were made", async () => {
	const said: string[] = [];
	const out = vi.spyOn(process.stdout, "write").mockImplementation((text) => {
		said.push(String(text));
		return true;
	});
	const id = crypto.randomUUID();
	vi.stubEnv("PSYTOGEN_DEPLOY", id);
	try {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const { sql } = yield* postgresStore(url);
						const none = new URL("file:///none/");
						const server = databasePause(sql, none);
						expect(yield* server.ask(undefined)).toBeUndefined();
						yield* makeDeploys(sql);
						yield* takeTurn(sql, id, "first");
						let paused: string | undefined;
						yield* Effect.gen(function* () {
							yield* Effect.sleep(1_000);
							paused = (yield* server.ask(paused))?.id;
						}).pipe(Effect.forever, Effect.forkScoped);
						const code = yield* Effect.promise(() =>
							deployCommand(["pause"], url, none),
						);
						expect([code, said.join("")]).toEqual([
							0,
							"deploy: 1 server is paused and idle\n",
						]);
					}),
				),
			),
		);
	} finally {
		out.mockRestore();
		vi.unstubAllEnvs();
	}
});

test("a deploy's standing is read on a connection that can write nothing, its tables made or not: who a pause holds, the migration it waits on, a deploy whose turn lapsed, and no server's row added", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { sql } = yield* postgresStore(url);
					const reads = yield* postgresStore(
						`${url}?options=${encodeURIComponent("-c default_transaction_read_only=on")}`,
					);
					const held = ({ last, pause, servers }: DeployStanding) => [
						last?.state,
						pause?.holds,
						pause?.without,
						servers?.heard,
					];
					const standing = Effect.map(deployStanding(reads.sql), held);
					const lapse = sql`UPDATE psytogen_deploy.deploys SET until = clock_timestamp()`;
					expect(yield* deployStanding(reads.sql)).toEqual({
						last: null,
						pause: null,
						servers: null,
					});
					yield* makeDeploys(sql);
					const id = crypto.randomUUID();
					yield* takeTurn(sql, id, "a", "2_b");
					expect(yield* standing).toEqual([
						"planning",
						undefined,
						undefined,
						0,
					]);
					yield* moveDeploy(sql, "paused", id);
					expect(yield* standing).toEqual([
						"paused",
						"every server",
						undefined,
						0,
					]);
					yield* lapse;
					expect(yield* standing).toEqual(["lapsed", undefined, undefined, 0]);
					yield* sql`UPDATE psytogen_deploy.deploys SET until = clock_timestamp() + interval '1 minute'`;
					yield* moveDeploy(sql, "done", id);
					expect(yield* standing).toEqual([
						"done",
						"servers started before it",
						undefined,
						0,
					]);
					yield* lapse;
					yield* sql`CREATE TABLE _prisma_migrations
						(migration_name text, finished_at timestamptz, rolled_back_at timestamptz)`;
					yield* sql`INSERT INTO _prisma_migrations VALUES ('2_b', now(), NULL)`;
					expect(yield* standing).toEqual([
						"done",
						"servers without the migration",
						"2_b",
						0,
					]);
					expect(yield* sql`SELECT FROM psytogen_deploy.servers`).toEqual([]);
				}),
			),
		),
	);
});
