import { randomBytes } from "node:crypto";
import pg from "pg";

export const COMPOSE_DATABASE =
	"postgres://postgres:postgres@localhost:5432/postgres";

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

export async function withTestDatabase(
	use: (connectionString: string) => Promise<void>,
	admin = process.env.DATABASE_URL ?? COMPOSE_DATABASE,
): Promise<void> {
	const client = new pg.Client({ connectionString: admin });
	await client.connect();
	try {
		const name = `test_${await serverStamp(client)}_${randomBytes(8).toString("hex")}`;
		const url = new URL(admin);
		url.pathname = `/${name}`;
		await client.query(`CREATE DATABASE ${name}`);
		try {
			await use(url.toString());
		} finally {
			await client.query(`DROP DATABASE ${name} WITH (FORCE)`);
		}
	} finally {
		await client.end();
	}
}

export async function offersExtension(
	admin: string,
	extension: string,
): Promise<boolean> {
	const client = new pg.Client({ connectionString: admin });
	await client.connect();
	try {
		const found = await client.query(
			"SELECT 1 FROM pg_available_extensions WHERE name = $1",
			[extension],
		);
		return found.rowCount === 1;
	} finally {
		await client.end();
	}
}
