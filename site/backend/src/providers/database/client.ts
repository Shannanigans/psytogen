import { PrismaPg } from "@prisma/adapter-pg";
import { Redacted } from "effect";
import pg from "pg";
import { PrismaClient } from "../../../generated/prisma/client.ts";
import { DATABASE_URL, readConfig } from "../env/env.ts";

export function prismaClient(
	on: pg.Pool | Redacted.Redacted<string> = readConfig(DATABASE_URL),
) {
	return new PrismaClient({
		adapter: new PrismaPg(
			Redacted.isRedacted(on) ? { connectionString: Redacted.value(on) } : on,
		),
	});
}

export function databasePool(
	url: Redacted.Redacted<string> = readConfig(DATABASE_URL),
): pg.Pool {
	const pool = new pg.Pool({ connectionString: Redacted.value(url) });
	pool.on("error", (error) => {
		process.stderr.write(
			`database: an idle connection ended: ${error.message}\n`,
		);
	});
	return pool;
}
