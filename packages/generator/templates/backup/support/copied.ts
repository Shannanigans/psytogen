import { readdirSync } from "node:fs";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Effect } from "effect";
import pg from "pg";
import { vi } from "vitest";
import { store } from "../src/modules/Backup/adapters/backup/store/index.ts";
import { DEVELOPMENT_KEY } from "../src/modules/Backup/stored.ts";
import { withStore } from "../src/modules/Files/objects.ts";
import { withTestDatabase } from "./database.ts";

export const asked = async <A>(url: string, sql: string): Promise<A[]> => {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		return (await client.query(sql)).rows as A[];
	} finally {
		await client.end();
	}
};

const APPLIED = `CREATE TABLE "_prisma_migrations" (
	id VARCHAR(36) PRIMARY KEY NOT NULL, checksum VARCHAR(64) NOT NULL,
	finished_at TIMESTAMPTZ, migration_name VARCHAR(255) NOT NULL, logs TEXT,
	rolled_back_at TIMESTAMPTZ, started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	applied_steps_count INTEGER NOT NULL DEFAULT 0);
	INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name)
	SELECT md5(name), '', now(), name FROM unnest('{${readdirSync(
		new URL("../prisma/migrations/", import.meta.url),
		{ withFileTypes: true },
	)
		.filter((entry) => entry.isDirectory())
		.map(({ name }) => name)
		.join()}}'::text[]) AS name`;

export const turnOn = async (url: string) => {
	const server = new URL(url);
	server.pathname = "/postgres";
	const turn = new pg.Client({ connectionString: server.href });
	await turn.connect();
	await turn.query(
		"SELECT pg_advisory_lock(hashtext('backend/test/copied.ts'))",
	);
	return () => turn.end();
};

const taken: string[] = [];
const made = store.make();
const adapter = {
	...made,
	take: (until: Date) =>
		Effect.tap(made.take(until), ({ id }) =>
			Effect.sync(() => {
				taken.push(id);
			}),
		),
};

export const given = async (use: (url: string) => Promise<void>) =>
	withTestDatabase(async (url) => {
		vi.stubEnv("DATABASE_URL", url);
		vi.stubEnv("BACKUP_KEY", process.env.BACKUP_KEY || DEVELOPMENT_KEY);
		const end = await turnOn(url);
		await asked(url, APPLIED);
		const name = new URL(url).pathname.slice(1);
		vi.spyOn(store, "make").mockReturnValue(adapter);
		try {
			await use(url);
		} finally {
			const beside = await asked<{ made: string }>(
				url,
				`SELECT format('DROP DATABASE %I WITH (FORCE)', datname) AS made FROM pg_database
				WHERE left(datname, 32) = left('${name}', 32) AND datname ~ '_(restored|before)_[0-9]{14}$'`,
			);
			for (const { made } of beside) await asked(url, made);
			await Effect.runPromise(
				withStore(async (s3, bucket) => {
					for (const id of taken.splice(0)) {
						await s3.send(
							new DeleteObjectCommand({ Bucket: bucket, Key: `backups/${id}` }),
						);
					}
				}),
			);
			await end();
		}
	});
