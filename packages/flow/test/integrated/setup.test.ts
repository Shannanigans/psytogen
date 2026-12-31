import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { COMPOSE_DATABASE, serverStamp } from "../database.ts";
import { dropIdleDatabases } from "../setup.ts";

const admin = process.env.DATABASE_URL ?? COMPOSE_DATABASE;

const on = (name: string) => {
	const url = new URL(admin);
	url.pathname = `/${name}`;
	return url.toString();
};

const hex = randomBytes(8).toString("hex");
const first = `stale_${hex}a`;
const second = `stale_${hex}b`;
const client = new pg.Client({ connectionString: admin });
const named: string[] = [];
let holder: pg.Client | undefined;

const dated = async (prefix: string, secondsBack: number) =>
	`${prefix}_${await serverStamp(client, secondsBack)}_${randomBytes(8).toString("hex")}`;

const left = async (prefix: string) =>
	(
		await client.query(
			"SELECT datname FROM pg_database WHERE starts_with(datname, $1) ORDER BY datname",
			[`${prefix}_`],
		)
	).rows.map((row) => row.datname);

const names = {
	young: "",
	old: "",
	older: `${first}_${randomBytes(16).toString("hex")}`,
	other: `${first}_other`,
	held: "",
};

beforeAll(async () => {
	await client.connect();
	names.young = await dated(first, 0);
	names.old = await dated(first, 2 * 60 * 60);
	names.held = await dated(second, 2 * 60 * 60);
	for (const name of [
		names.young,
		names.old,
		names.older,
		names.other,
		names.held,
	]) {
		await client.query(`CREATE DATABASE ${name}`);
		named.push(name);
	}
	holder = new pg.Client({ connectionString: on(names.held) });
	await holder.connect();
});

afterAll(async () => {
	await holder?.end().catch(() => undefined);
	for (const name of named) {
		await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
	}
	await client.end();
}, 120_000);

test("drops an idle database whose name is two hours behind the server's clock and one in the older random form; keeps one made now and a name in neither form", async () => {
	const dropped = await dropIdleDatabases(admin, first);
	expect(dropped.sort()).toEqual([names.old, names.older].sort());
	expect(await left(first)).toEqual([names.other, names.young].sort());
}, 120_000);

test("keeps an old one a session holds", async () => {
	expect(await dropIdleDatabases(admin, second)).toEqual([]);
	expect(await left(second)).toEqual([names.held]);
}, 30_000);
