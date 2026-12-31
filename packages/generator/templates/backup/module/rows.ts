import { readFile } from "node:fs/promises";
import pg from "pg";
import { BackupError } from "./said.ts";

const MIGRATIONS = new URL("../../../prisma/migrations/", import.meta.url);

const PAGE = 500;
const BATCH = 4 * 1024 * 1024;

const PASSED = 1_000_000;

const TOLD = 15_000;

const teller = () => {
	let last = Date.now();
	return (line: () => string) => {
		if (Date.now() - last < TOLD) return;
		last = Date.now();
		console.error(`backup: ${line()}`);
	};
};

type Column = { readonly name: string; readonly type: string };

type Head = {
	readonly format: 1;
	readonly transaction: string;
	readonly migrations: readonly {
		readonly name: string;
		readonly sql: string;
	}[];
	readonly sequences: readonly {
		readonly name: string;
		readonly value: string;
	}[];
};

type Table = { readonly table: string; readonly columns: readonly Column[] };
type End = { readonly rows: Readonly<Record<string, number>> };

const APPLIED = `CREATE TABLE "_prisma_migrations" (
	id VARCHAR(36) PRIMARY KEY NOT NULL, checksum VARCHAR(64) NOT NULL,
	finished_at TIMESTAMPTZ, migration_name VARCHAR(255) NOT NULL, logs TEXT,
	rolled_back_at TIMESTAMPTZ, started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
	applied_steps_count INTEGER NOT NULL DEFAULT 0)`;

/** Each value's text is then exact, whatever the server's own settings, and a row a policy hides is an error, never left out. */
const EXACT = `SET timezone = 'UTC'; SET datestyle = 'ISO'; SET intervalstyle = 'postgres';
	SET extra_float_digits = 1; SET bytea_output = 'hex'; SET statement_timeout = 0;
	SET idle_in_transaction_session_timeout = 0; SET row_security = off; SET search_path = public`;

const OURS = `n.nspname !~ '^pg_' AND n.nspname NOT IN ('information_schema', 'psytogen_deploy')
	AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')`;

export async function connected<A>(
	url: string,
	use: (client: pg.Client) => Promise<A>,
): Promise<A> {
	const client = new pg.Client({ connectionString: url });
	client.on("error", () => {});
	await client.connect();
	try {
		await client.query(EXACT);
		return await use(client);
	} finally {
		await client.end().catch(() => {});
	}
}

const tablesOf = async (client: pg.Client): Promise<Table[]> =>
	(
		await client.query<Table>(`SELECT format('%I.%I', n.nspname, c.relname) AS "table",
			(SELECT coalesce(json_agg(json_build_object('name', quote_ident(a.attname),
					'type', format_type(a.atttypid, a.atttypmod)) ORDER BY a.attnum), '[]')
				FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0
				AND NOT a.attisdropped AND a.attgenerated = '') AS columns
			FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE c.relkind = 'r' AND ${OURS} ORDER BY 1`)
	).rows;

async function headOf(client: pg.Client): Promise<Head> {
	const applied = await client.query<{ name: string; done: boolean }>(
		`SELECT migration_name AS name, finished_at IS NOT NULL AS done
		FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY started_at, migration_name`,
	);
	const migrations: { name: string; sql: string }[] = [];
	for (const { name, done } of applied.rows) {
		if (!done) {
			throw new BackupError(
				`the migration ${name} failed and is not resolved, so the tables are not known`,
			);
		}
		const sql = await readFile(
			new URL(`${encodeURIComponent(name)}/migration.sql`, MIGRATIONS),
			"utf8",
		).catch(() => {
			throw new BackupError(
				`the database has the migration ${name}, which this code does not hold`,
			);
		});
		migrations.push({ name, sql });
	}
	const sequences = await client.query<{ name: string; value: string }>(
		`SELECT format('%I.%I', n.nspname, c.relname) AS name, s.last_value::text AS value
		FROM pg_sequences s JOIN pg_namespace n ON n.nspname = s.schemaname
		JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = s.sequencename
		WHERE s.last_value IS NOT NULL AND ${OURS} ORDER BY 1`,
	);
	const next = await client.query<{ transaction: string }>(
		"SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS transaction",
	);
	return {
		format: 1,
		transaction: next.rows[0]?.transaction ?? "0",
		migrations,
		sequences: sequences.rows,
	};
}

export async function* linesOf(url: string): AsyncGenerator<string> {
	const client = new pg.Client({ connectionString: url });
	client.on("error", () => {});
	await client.connect();
	try {
		await client.query(EXACT);
		await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
		yield JSON.stringify(await headOf(client));
		const rows: Record<string, number> = {};
		for (const { table, columns } of await tablesOf(client)) {
			yield JSON.stringify({ table, columns } satisfies Table);
			rows[table] = 0;
			const values = columns.map(({ name }) => `${name}::text`).join(", ");
			await client.query(
				`DECLARE page NO SCROLL CURSOR FOR SELECT ARRAY[${values}]::text[]::text AS line FROM ONLY ${table}`,
			);
			for (let asked = 1; ; ) {
				const page = await client.query<{ line: string }>(
					`FETCH ${asked} FROM page`,
				);
				let size = 1;
				for (const { line } of page.rows) {
					size += line.length;
					yield JSON.stringify(line);
				}
				rows[table] += page.rows.length;
				if (page.rows.length < asked) break;
				const fit = Math.floor((asked * BATCH) / size);
				asked = Math.max(1, Math.min(PAGE, asked * 4, fit));
			}
			await client.query("CLOSE page");
		}
		yield JSON.stringify({ rows } satisfies End);
	} finally {
		await client.end().catch(() => {});
	}
}

/** Has the server's next transaction be no lower than `transaction`: a fact of a later one would be read by nobody until then. */
async function passTransactions(client: pg.Client, transaction: string) {
	await client.query("SET synchronous_commit = off");
	const began = Date.now();
	const tell = teller();
	let first: number | undefined;
	for (;;) {
		const { rows } = await client.query<{ left: string }>(
			"SELECT ($1::bigint - pg_snapshot_xmax(pg_current_snapshot())::text::bigint)::text AS left",
			[transaction],
		);
		const left = Number(rows[0]?.left ?? 0);
		if (left <= 0) break;
		if (first === undefined) {
			first = left;
			if (left > PASSED) {
				console.error(
					`backup: this server is younger than the one copied: ${left} transactions to pass before the rows are loaded, a few minutes for each hundred million`,
				);
			}
		}
		const passed = first - left;
		tell(
			() =>
				`${left} transactions left to pass, about ${Math.ceil(((Date.now() - began) / passed) * (left / 60_000))} min`,
		);
		await client.query(`DO $$ BEGIN FOR i IN 1..${Math.min(left, PASSED)} LOOP
			PERFORM pg_current_xact_id(); COMMIT; END LOOP; END $$`);
	}
	await client.query("SET synchronous_commit = on");
}

async function setAside(client: pg.Client): Promise<string[]> {
	const { rows } = await client.query<{ away: string; back: string }>(
		`SELECT format('ALTER TABLE %s DROP CONSTRAINT %I', conrelid::regclass, conname) AS away,
			format('ALTER TABLE %s ADD CONSTRAINT %I %s', conrelid::regclass, conname, pg_get_constraintdef(k.oid)) AS back
		FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE k.contype = 'f' AND k.conparentid = 0 AND ${OURS}
		UNION ALL SELECT format('ALTER TABLE %s DISABLE TRIGGER %I', tgrelid::regclass, tgname),
			format('ALTER TABLE %s ENABLE %s TRIGGER %I', tgrelid::regclass,
				CASE tgenabled WHEN 'A' THEN 'ALWAYS' WHEN 'R' THEN 'REPLICA' ELSE '' END, tgname)
		FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE NOT tgisinternal AND tgenabled <> 'D' AND tgparentid = 0 AND ${OURS}`,
	);
	for (const { away } of rows) await client.query(away);
	return rows.map(({ back }) => back);
}

export async function load(
	url: string,
	lines: AsyncIterable<string>,
): Promise<string[]> {
	return connected(url, async (client) => {
		const read = lines[Symbol.asyncIterator]();
		const first = await read.next();
		const head = first.done ? undefined : (JSON.parse(first.value) as Head);
		if (head?.format !== 1) {
			throw new BackupError("the copy is of a form this code does not read");
		}
		for (const { sql } of head.migrations) await client.query(sql);
		await client.query(EXACT);
		await client.query(APPLIED);
		await passTransactions(client, head.transaction);

		await client.query("BEGIN");
		const back = await setAside(client);
		const made = await tablesOf(client);
		if (made.length > 0) {
			await client.query(
				`TRUNCATE ${made.map(({ table }) => table).join(", ")}`,
			);
		}
		const plain: string[] = [];
		const makePlainly = async ({ table, columns }: Table) => {
			const held = made.find((each) => each.table === table);
			if (held === undefined) {
				const schema = /^(?:"(?:[^"]|"")+"|[^".]+)/.exec(table)?.[0];
				await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
				await client.query(`CREATE TABLE ${table} ()`);
				plain.push(table);
			}
			for (const { name, type } of columns) {
				const there = held?.columns.find((each) => each.name === name);
				if (there?.type === type) continue;
				await client.query(
					there === undefined
						? `ALTER TABLE ${table} ADD COLUMN ${name} ${type}`
						: `ALTER TABLE ${table} ALTER COLUMN ${name} DROP DEFAULT,
							ALTER COLUMN ${name} TYPE ${type} USING ${name}::text::${type}`,
				);
				if (held !== undefined) plain.push(`${table}.${name}`);
			}
		};

		const tell = teller();
		const rows: Record<string, number> = {};
		let into: Table | undefined;
		let batch: string[] = [];
		let size = 0;
		let end: End | undefined;
		const write = async () => {
			if (into === undefined || batch.length === 0) return;
			const names = into.columns.map(({ name }) => name).join(", ");
			const values = into.columns
				.map(({ type }, at) => `r[${at + 1}]::${type}`)
				.join(", ");
			await client.query(
				into.columns.length === 0
					? `INSERT INTO ${into.table} SELECT FROM unnest($1::text[])`
					: `INSERT INTO ${into.table} (${names}) OVERRIDING SYSTEM VALUE SELECT ${values}
						FROM (SELECT line::text[] AS r FROM unnest($1::text[]) AS line OFFSET 0) AS lines`,
				[batch],
			);
			const loaded = (rows[into.table] ?? 0) + batch.length;
			rows[into.table] = loaded;
			tell(() => `loading ${into?.table}, ${loaded} rows so far`);
			batch = [];
			size = 0;
		};
		for (;;) {
			const { value, done } = await read.next();
			if (done) break;
			const line = JSON.parse(value) as string | Table | End;
			if (typeof line === "string") {
				batch.push(line);
				size += line.length;
				if (size >= BATCH || batch.length >= PAGE) await write();
				continue;
			}
			await write();
			if ("rows" in line) {
				end = line;
				continue;
			}
			into = line;
			rows[line.table] = 0;
			await makePlainly(line);
		}
		if (
			end === undefined ||
			Object.entries(end.rows).some(([table, held]) => rows[table] !== held)
		) {
			throw new BackupError("the copy does not hold every row it says it does");
		}
		for (const { name, value } of head.sequences) {
			await client.query(
				"SELECT setval(to_regclass($1), $2::bigint) WHERE to_regclass($1) IS NOT NULL",
				[name, value],
			);
		}
		for (const statement of back) await client.query(statement);
		const views = await client.query<{ name: string }>(
			`SELECT format('%I.%I', n.nspname, c.relname) AS name FROM pg_class c
			JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'm' AND ${OURS} ORDER BY c.oid`,
		);
		for (const { name } of views.rows) {
			await client.query(`REFRESH MATERIALIZED VIEW ${name}`);
		}
		await client.query("COMMIT");
		await client.query("ANALYZE");
		return plain;
	});
}
