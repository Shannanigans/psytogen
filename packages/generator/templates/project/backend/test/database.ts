import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { Redacted } from "effect";
import pg from "pg";
import { DATABASE_URL, readConfig } from "../src/providers/env/env.ts";

const NAME = "{{database}}";

export const PREFIX = `test_${NAME.replace(/[^a-z0-9_]/g, "_").slice(0, 24)}`;

export const IN_USE = "55006";

/** The server's clock, which the setup's cutoff reads too: the host's may be skewed. */
export async function serverStamp(
	client: pg.Client,
	secondsBack = 0,
): Promise<string> {
	const result = await client.query<{ at: string }>(
		"SELECT to_char((clock_timestamp() - make_interval(secs => $1)) AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISS') AS at",
		[secondsBack],
	);
	return String(result.rows[0]?.at);
}

/** `pool.end()` resolves before the sockets close: a forced drop then sends `57P01`, which nobody listens to. */
export async function endPool(pool: pg.Pool): Promise<void> {
	let open = pool.totalCount;
	const closed = new Promise<void>((resolve) => {
		if (open === 0) resolve();
		pool.on("remove", () => {
			open -= 1;
			if (open === 0) resolve();
		});
	});
	await pool.end();
	await closed;
}

const lockWaits = async (pool: pg.Pool) =>
	(
		await pool.query<{ n: number }>(
			`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
		)
	).rows[0]?.n ?? 0;

export const untilLock = async (
	pool: pg.Pool,
	want: number,
	settled: () => boolean,
	polls = 1,
): Promise<boolean> => {
	if (settled()) return false;
	if ((await lockWaits(pool)) >= want) return true;
	if (polls >= 500) return false;
	await new Promise((resolve) => setTimeout(resolve, 10));
	return untilLock(pool, want, settled, polls + 1);
};

async function dropTestDatabase(
	client: pg.Client,
	name: string,
): Promise<void> {
	try {
		await client.query(`DROP DATABASE ${name}`);
	} catch (error) {
		if ((error as { code?: unknown }).code !== IN_USE) throw error;
		await client.query(`DROP DATABASE ${name} WITH (FORCE)`);
	}
}

const MIGRATIONS = new URL("../prisma/migrations/", import.meta.url);

async function migrate(connectionString: string): Promise<void> {
	const client = new pg.Client({ connectionString });
	await client.connect();
	try {
		const names = readdirSync(MIGRATIONS, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name)
			.sort();
		for (const name of names) {
			await client.query(
				readFileSync(new URL(`${name}/migration.sql`, MIGRATIONS), "utf8"),
			);
		}
	} finally {
		await client.end();
	}
}

export async function withTestDatabase(
	use: (connectionString: string) => Promise<void>,
): Promise<void> {
	const admin = readConfig(DATABASE_URL);
	const client = new pg.Client({ connectionString: Redacted.value(admin) });
	await client.connect();
	try {
		const name = `${PREFIX}_${await serverStamp(client)}_${randomBytes(8).toString("hex")}`;
		const url = new URL(Redacted.value(admin));
		url.pathname = `/${name}`;
		await client.query(`CREATE DATABASE ${name}`);
		try {
			await migrate(url.toString());
			await use(url.toString());
		} finally {
			await dropTestDatabase(client, name);
		}
	} finally {
		await client.end();
	}
}
