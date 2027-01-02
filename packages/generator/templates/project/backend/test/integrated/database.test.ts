import { randomBytes } from "node:crypto";
import { recorded } from "@psytogen/runtime";
import { Effect, Redacted } from "effect";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { databasePool } from "../../src/providers/database/client.ts";
import { DATABASE_URL, readConfig } from "../../src/providers/env/env.ts";
import { openStore } from "../../src/providers/offers/offers.ts";
import { endPool, PREFIX, serverStamp, withTestDatabase } from "../database.ts";
import { dropIdleDatabases } from "../setup.ts";

const admin = readConfig(DATABASE_URL);

describe("withTestDatabase", () => {
	test("creates a database, answers SELECT 1 in it, and drops it after", async () => {
		let used = "";
		await withTestDatabase(async (connectionString) => {
			used = connectionString;
			const client = new pg.Client({ connectionString });
			await client.connect();
			try {
				const result = await client.query("SELECT 1 AS one");
				expect(result.rows[0]?.one).toBe(1);
			} finally {
				await client.end();
			}
		});
		const name = new URL(used).pathname.slice(1);
		expect(name).toMatch(new RegExp(`^${PREFIX}_[0-9]{14}_[0-9a-f]{16}$`));
		expect(name.length).toBeLessThanOrEqual(63);
		const client = new pg.Client({ connectionString: Redacted.value(admin) });
		await client.connect();
		try {
			const left = await client.query(
				"SELECT 1 FROM pg_database WHERE datname = $1",
				[name],
			);
			expect(left.rowCount).toBe(0);
		} finally {
			await client.end();
		}
	});

	test("drops plainly first: a session still closing when use returns ends on its own, never terminated", async () => {
		const errors: unknown[] = [];
		let closing: Promise<void> | undefined;
		await withTestDatabase(async (connectionString) => {
			const late = new pg.Client({ connectionString });
			late.on("error", (error) => errors.push(error));
			await late.connect();
			closing = new Promise((resolve) => setTimeout(resolve, 500)).then(() =>
				late.end(),
			);
		});
		await closing;
		expect(errors).toEqual([]);
	});

	test("endPool resolves once each of the pool's connections has closed", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const clients = await Promise.all([pool.connect(), pool.connect()]);
			for (const client of clients) client.release();
			let removed = 0;
			pool.on("remove", () => {
				removed += 1;
			});
			await endPool(pool);
			expect(removed).toBe(2);
		});
	});
});

describe("databasePool", () => {
	test("an idle connection the database ends is one stderr line, and the process goes on", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = databasePool(Redacted.make(connectionString));
			const written = vi
				.spyOn(process.stderr, "write")
				.mockImplementation(() => true);
			try {
				const client = await pool.connect();
				const ran = await client.query<{ pid: number }>(
					"SELECT pg_backend_pid() AS pid",
				);
				client.release();
				const removed = new Promise((resolve) => pool.once("remove", resolve));
				const other = new pg.Client({ connectionString });
				await other.connect();
				try {
					await other.query("SELECT pg_terminate_backend($1)", [
						ran.rows[0]?.pid,
					]);
				} finally {
					await other.end();
				}
				await removed;
				expect(written).toHaveBeenCalledWith(
					"database: an idle connection ended: terminating connection due to administrator command\n",
				);
			} finally {
				written.mockRestore();
				await endPool(pool);
			}
		});
	});
});

describe("openStore", () => {
	test("a model call no flow and no service makes is recorded in the store while it is open, and counted in its hour", async () => {
		await withTestDatabase(async (connectionString) => {
			const call = recorded(
				Effect.succeed({ usage: { model: "m-1", input: 10, output: 5 } }),
				{},
			);
			const calls = await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const { raw } = yield* openStore(connectionString, []);
						yield* call;
						return yield* raw.sql`SELECT calls::int4 FROM model_costs`;
					}),
				),
			);
			expect(calls).toEqual([{ calls: 1 }]);
		});
	});
});

// Each `CREATE` and `DROP DATABASE` waits for a checkpoint, seconds under a
// loaded server: hence the 120 000 ms bounds.
describe("dropIdleDatabases", () => {
	const prefix = `stale_${randomBytes(8).toString("hex")}`;
	const client = new pg.Client({ connectionString: Redacted.value(admin) });
	const made: string[] = [];

	beforeAll(() => client.connect());

	afterAll(async () => {
		for (const name of made) {
			await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
		}
		await client.end();
	}, 120_000);

	test("drops an idle database whose name is 31 minutes behind the server's clock; keeps one 25 minutes behind, one made now, one of 32 hex and a name in neither form", async () => {
		const dated = async (secondsBack: number) =>
			`${prefix}_${await serverStamp(client, secondsBack)}_${randomBytes(8).toString("hex")}`;
		const old = await dated(31 * 60);
		const recent = await dated(25 * 60);
		const young = await dated(0);
		const older = `${prefix}_${randomBytes(16).toString("hex")}`;
		const other = `${prefix}_other`;
		for (const name of [old, recent, young, older, other]) {
			await client.query(`CREATE DATABASE ${name}`);
			made.push(name);
		}
		const dropped = await dropIdleDatabases(admin, prefix);
		expect(dropped).toEqual([old]);
		const left = await client.query<{ datname: string }>(
			"SELECT datname FROM pg_database WHERE starts_with(datname, $1) ORDER BY datname",
			[`${prefix}_`],
		);
		expect(left.rows.map((row) => row.datname)).toEqual(
			[older, other, recent, young].sort(),
		);
	}, 120_000);
});
