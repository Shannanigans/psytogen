// Without `DATABASE_URL` the setup writes its reason to stderr before it
// throws: Vitest's printer fails on that error's stack.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Redacted } from "effect";
import pg from "pg";
import {
	DATABASE_URL,
	readConfig,
	requireAddress,
} from "../src/providers/env/env.ts";
import { IN_USE, PREFIX, serverStamp } from "./database.ts";

/** Raise it for a test that runs longer: a younger database may be another run's. */
export const LEFT_AFTER = 30 * 60;

/** Without `FORCE`: a database a session holds may be another run's, and is kept. */
export async function dropIdleDatabases(
	admin: Redacted.Redacted<string>,
	prefix = PREFIX,
	olderThan = LEFT_AFTER,
): Promise<string[]> {
	const dated = new RegExp(`^${prefix}_([0-9]{14})_[0-9a-f]{16}$`);
	const client = new pg.Client({ connectionString: Redacted.value(admin) });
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
			if (made === undefined || made > cutoff) continue;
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

const MIGRATIONS = new URL("../prisma/migrations/", import.meta.url);

export function extensionsIn(sql: string): string[] {
	const text = sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
	const statement =
		/\bcreate\s+extension\s+(?:if\s+not\s+exists\s+)?("(?:[^"]|"")+"|[a-z_][a-z0-9_$]*)/gi;
	return [...text.matchAll(statement)].map(([, name = ""]) =>
		name.startsWith('"')
			? name.slice(1, -1).replaceAll('""', '"')
			: name.toLowerCase(),
	);
}

export async function requireExtensions(
	admin: Redacted.Redacted<string>,
	migrations: URL = MIGRATIONS,
): Promise<string[]> {
	const names = [
		...new Set(
			readdirSync(migrations, { withFileTypes: true })
				.filter((entry) => entry.isDirectory())
				.map((entry) => entry.name)
				.sort()
				.map((name) => new URL(`${name}/migration.sql`, migrations))
				.filter((file) => existsSync(file))
				.flatMap((file) => extensionsIn(readFileSync(file, "utf8"))),
		),
	];
	if (names.length === 0) return [];
	const client = new pg.Client({ connectionString: Redacted.value(admin) });
	await client.connect();
	let offered: Set<string>;
	try {
		const found = await client.query<{ name: string }>(
			"SELECT name FROM pg_available_extensions WHERE name = ANY($1::text[])",
			[names],
		);
		offered = new Set(found.rows.map((row) => row.name));
	} finally {
		await client.end();
	}
	const missing = names.filter((name) => !offered.has(name));
	if (missing.length > 0) {
		const message = missing
			.map(
				(name) =>
					`the integrated run needs the Postgres extension "${name}", which this server does not offer; compose.yaml names an image that has it (docker compose up -d --wait)`,
			)
			.join("\n");
		process.stderr.write(`${message}\n`);
		throw new Error(message);
	}
	return names;
}

export default async function setup(): Promise<void> {
	let admin: Redacted.Redacted<string>;
	try {
		admin = readConfig(DATABASE_URL);
		requireAddress(admin);
	} catch (error) {
		process.stderr.write(`${(error as Error).message}\n`);
		throw error;
	}
	await dropIdleDatabases(admin);
	await requireExtensions(admin);
}
