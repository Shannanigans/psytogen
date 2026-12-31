import pg from "pg";
import { COMPOSE_DATABASE, serverStamp } from "./database.js";

const IN_USE = "55006";

/** In seconds. A younger database may be another run's: the slowest whole run measured took 245 s. */
export const LEFT_AFTER = 30 * 60;

export async function dropIdleDatabases(
	admin: string,
	prefix = "test",
	olderThan = LEFT_AFTER,
): Promise<string[]> {
	const dated = new RegExp(`^${prefix}_([0-9]{14})_[0-9a-f]{16}$`);
	const older = new RegExp(`^${prefix}_[0-9a-f]{32}$`);
	const client = new pg.Client({ connectionString: admin });
	await client.connect();
	try {
		const cutoff = await serverStamp(client, olderThan);
		const found = await client.query<{ datname: string }>(
			"SELECT datname FROM pg_database WHERE starts_with(datname, $1) ORDER BY datname",
			[`${prefix}_`],
		);
		const dropped: string[] = [];
		for (const { datname } of found.rows) {
			const made = dated.exec(datname)?.[1];
			if (made === undefined ? !older.test(datname) : made > cutoff) continue;
			try {
				await client.query(
					`DROP DATABASE IF EXISTS "${datname.replaceAll('"', '""')}"`,
				);
				dropped.push(datname);
			} catch (error) {
				if ((error as { code?: unknown }).code !== IN_USE) throw error;
			}
		}
		return dropped;
	} finally {
		await client.end();
	}
}

export default async function setup(): Promise<void> {
	await dropIdleDatabases(process.env.DATABASE_URL ?? COMPOSE_DATABASE);
}
