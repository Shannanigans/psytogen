import { existsSync, readdirSync } from "node:fs";
import type { Redacted } from "effect";
import { describeDatabase } from "../../providers/env/env.ts";

const MIGRATIONS = new URL("../../../prisma/migrations/", import.meta.url);

const UNDEFINED_TABLE = "42P01";

export const DEPLOY = "run pnpm --filter ./backend db:deploy";
export const COMPOSE = "run docker compose up -d --wait";

export interface Database {
	query(text: string): Promise<{ rows: { migration_name: string }[] }>;
	end(): Promise<void>;
}

export function unapplied(
	directories: readonly string[],
	applied: readonly string[],
): string[] {
	const done = new Set(applied);
	return directories.filter((name) => !done.has(name)).sort();
}

export function migrationsIn(root: URL = MIGRATIONS): string[] {
	return readdirSync(root, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isDirectory() &&
				existsSync(new URL(`${entry.name}/migration.sql`, root)),
		)
		.map((entry) => entry.name)
		.sort();
}

async function appliedIn(database: Database): Promise<string[]> {
	try {
		const result = await database.query(
			"SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL",
		);
		return result.rows.map((row) => row.migration_name);
	} catch (error) {
		if ((error as { code?: unknown }).code === UNDEFINED_TABLE) return [];
		throw error;
	}
}

function reasonOf(error: unknown): string {
	const message = error instanceof Error ? error.message.split("\n")[0] : "";
	const code = (error as { code?: unknown } | undefined)?.code;
	return message || (typeof code === "string" ? code : "no answer");
}

export async function migrationProblems(
	database: Database,
	url: Redacted.Redacted<string>,
	root: URL = MIGRATIONS,
): Promise<string[]> {
	const directories = migrationsIn(root);
	let applied: string[];
	try {
		applied = await appliedIn(database);
	} catch (error) {
		return [
			`database: cannot reach ${describeDatabase(url)}: ${reasonOf(error)}`,
			`database: ${COMPOSE}`,
		];
	}
	const missing = unapplied(directories, applied);
	if (missing.length === 0) return [];
	return [
		...missing.map((name) => `database: migration ${name} is not applied`),
		`database: ${DEPLOY}`,
	];
}

export async function requireMigrations(
	pool: Database,
	url: Redacted.Redacted<string>,
): Promise<void> {
	const lines = await migrationProblems(pool, url);
	if (lines.length === 0) return;
	await new Promise<void>((written) => {
		process.stderr.write(`${lines.join("\n")}\n`, () => written());
	});
	await pool.end();
	process.exit(1);
}
