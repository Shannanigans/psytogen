import { Redacted } from "effect";
import { connected } from "./rows.ts";
import { BackupError, said } from "./said.ts";

const stampOf = (now: Date) =>
	now.toISOString().replace(/\D/g, "").slice(0, 14);

const nameAt = (url: string) =>
	decodeURIComponent(new URL(url).pathname.slice(1));

const named = (url: string, name: string) => {
	const at = new URL(url);
	at.pathname = `/${encodeURIComponent(name)}`;
	return at.href;
};

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

const stemOf = (live: string) =>
	Buffer.from(live)
		.subarray(0, 32)
		.toString("utf8")
		.replace(/\uFFFD$/, "");

/** A name of `live`'s with why and when after it, within the 63 bytes Postgres keeps of one. */
const marked = (live: string, why: string) =>
	`${stemOf(live)}_${why}_${stampOf(new Date())}`;

export async function besideOf(
	live: Redacted.Redacted<string>,
	use: (url: string) => Promise<unknown>,
): Promise<Redacted.Redacted<string>> {
	const url = Redacted.value(live);
	const name = marked(nameAt(url), "restored");
	await connected(url, async (client) => {
		const { rows } = await client.query<{ made: string }>(
			`SELECT format('CREATE DATABASE %I TEMPLATE template0 ENCODING %L LC_COLLATE %L LC_CTYPE %L',
				$1::text, pg_encoding_to_char(encoding), datcollate, datctype) AS made
			FROM pg_database WHERE datname = current_database()`,
			[name],
		);
		await client.query(rows[0]?.made as string);
	});
	const made = named(url, name);
	try {
		await use(made);
	} catch (error) {
		await connected(url, (client) =>
			client.query(`DROP DATABASE ${quoted(name)} WITH (FORCE)`),
		).catch(() => {});
		throw error;
	}
	return Redacted.make(made);
}

export const dropBeside = (
	made: Redacted.Redacted<string>,
): Promise<unknown> => {
	const url = Redacted.value(made);
	return connected(named(url, "postgres"), (client) =>
		client.query(`DROP DATABASE ${quoted(nameAt(url))} WITH (FORCE)`),
	);
};

const TRIES = 5;

export type Placed = {
	readonly before?: string;
	readonly left: readonly string[];
};

export async function putInPlace(
	live: Redacted.Redacted<string>,
	restored: Redacted.Redacted<string>,
): Promise<Placed> {
	const [from, to] = [Redacted.value(live), Redacted.value(restored)];
	if (new URL(from).host !== new URL(to).host) {
		throw new BackupError(
			`the restored database, ${nameAt(to)}, is on another server, so it takes no other's name; set DATABASE_URL to it and start the server again`,
		);
	}
	const [name, held] = [nameAt(from), nameAt(to)];
	const before = marked(name, "before");
	const elsewhere = name === "postgres" ? "template1" : "postgres";
	return connected(named(from, elsewhere), async (client) => {
		for (let tried = 1; ; tried++) {
			await client.query(
				"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ANY($1::text[])",
				[[name, held]],
			);
			try {
				await client.query("BEGIN");
				await client.query(
					`ALTER DATABASE ${quoted(name)} RENAME TO ${quoted(before)}`,
				);
				await client.query(
					`ALTER DATABASE ${quoted(held)} RENAME TO ${quoted(name)}`,
				);
				await client.query("COMMIT");
				break;
			} catch (error) {
				await client.query("ROLLBACK").catch(() => {});
				const inUse = (error as { code?: unknown }).code === "55006";
				if (inUse && tried < TRIES) continue;
				throw new BackupError(
					`${said(error)}; the database in use is as it was, and the restored one, everybody's data in it, is left as ${held}, to drop`,
				);
			}
		}
		const { rows } = await client.query<{ datname: string }>(
			`SELECT datname FROM pg_database WHERE starts_with(datname, $1)
			AND substr(datname, length($1) + 1) ~ '^_(before|restored)_[0-9]{14}$' ORDER BY datname`,
			[stemOf(name)],
		);
		return { before, left: rows.map(({ datname }) => datname) };
	});
}
