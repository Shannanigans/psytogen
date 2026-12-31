import { expect, test } from "vitest";
import {
	actsOutside,
	endsItsRecord,
	endsTooSoon,
	framedMigration,
	migrationForm,
	sameButFrame,
	statesNothing,
} from "./migration-frame.js";

test("a migration written between the two lines ends its own record first, told by its own name alone, and drift takes one an earlier release wrote for the same", () => {
	const sql = '-- CreateTable\nCREATE TABLE "a" ();\n\nSELECT 1;\n';
	const written = framedMigration("1_a", sql);
	const form = migrationForm(written);
	expect(form).toMatchObject({ form: "whole" });
	expect(
		form.form === "whole" && form.within.map(({ words }) => words),
	).toEqual(["DO '…'", 'CREATE TABLE "a" ()', "SELECT 1"]);
	expect(endsItsRecord("1_a", written)).toBe(true);
	const earlier = `BEGIN;\n\n${sql.trimEnd()}\n\nCOMMIT;\n`;
	for (const [name, text] of [
		["1_b", written],
		["1_a", earlier],
		["1_a", written.replace(/^COMMIT;$/m, "")],
		["1_a", written.replace("SELECT 1;", "COMMIT;\nBEGIN;")],
		["1_a", written.replace("CREATE TABLE", "SELECT 2;\nCREATE TABLE")],
	] as const)
		expect([text, endsItsRecord(name, text)]).toEqual([
			text,
			text.includes("SELECT 2"),
		]);
	expect(
		endsItsRecord("1_a", framedMigration("1_a", "SELECT dblink_exec('c', '')")),
	).toBe(false);
	const parted = written.replace("SELECT 1;", "COMMIT;\nBEGIN;\nSELECT 1;");
	const unframed = written.replace(/^(?:BEGIN|COMMIT);$/gm, "");
	expect([written, earlier, sql, parted, unframed].map(endsTooSoon)).toEqual([
		false,
		false,
		false,
		true,
		true,
	]);
	for (const other of [sql, earlier, framedMigration("2_a", sql)])
		expect(sameButFrame(other, written)).toBe(true);
	expect(sameButFrame(sql.replace("1", "2"), written)).toBe(false);
	expect(["-- This is an empty migration.", sql].map(statesNothing)).toEqual([
		true,
		false,
	]);
});

const within = (...statements: string[]) =>
	`BEGIN;\n${statements.join(";\n")};\nCOMMIT;\n`;

test("whole is what stands between the two lines, or one statement: a semicolon in a literal, a name, a comment or a body parts nothing", () => {
	const whole = [
		within("CREATE TABLE a (id text)", "ALTER TABLE a ADD b text"),
		`-- first\n/* a; /* nested; */ b; */ begin;\nSELECT 1;\nSELECT 2;\ncommit; -- done;`,
		within(
			"INSERT INTO a VALUES ('COMMIT; ''x;', E'it\\'s; COMMIT;', $$;$$)",
			"DO $f$ BEGIN PERFORM 1; COMMIT; END; $f$",
			'ALTER TABLE "a;b" ADD c$d$e text',
			"CREATE FUNCTION f() RETURNS int BEGIN ATOMIC SELECT 1; SELECT 2; END",
			"ROLLBACK TO SAVEPOINT s",
			"ALTER TYPE mood ADD VALUE 'sad'",
			"ALTER TYPE mood ADD VALUE 'glad'",
			"REFRESH MATERIALIZED VIEW CONCURRENTLY v",
		),
	];
	expect(
		whole
			.map(migrationForm)
			.map((form) => [
				form.form,
				form.form === "whole" ? form.within.length : undefined,
			]),
	).toEqual([
		["whole", 2],
		["whole", 2],
		["whole", 8],
	]);
	for (const one of ["", "-- none\n", 'DROP TABLE "a";\n'])
		expect(migrationForm(one)).toEqual({ form: "whole", within: [] });
});

test("one that would leave part of itself is not whole: no frame, a transaction ended inside it, a statement that runs in none or a value used where it is added", () => {
	const loose = (sql: string) => expect(migrationForm(sql).form).toBe("loose");
	loose("CREATE TABLE a ();\nSELECT 1;");
	loose(`SELECT 1;\n${within("SELECT 2")}`);
	loose(within("SELECT 1", "COMMIT", "BEGIN", "SELECT 2"));
	loose(within("SELECT 1", "ROLLBACK", "SELECT 2"));
	loose(within("SELECT 1", "END WORK"));
	const apart = (sql: string, statement: string, alone = false) => {
		const form = migrationForm(sql);
		expect(form).toMatchObject({ form: "apart", statement, alone });
		expect(form.form === "apart" && form.within.length > 0).toBe(
			sql.startsWith("BEGIN;"),
		);
	};
	const index = "CREATE UNIQUE INDEX /* now */ concurrently i ON a (id)";
	apart(index, "CREATE UNIQUE INDEX CONCURRENTLY", true);
	apart(within(index), "CREATE UNIQUE INDEX CONCURRENTLY");
	apart(`SELECT 1;\n${index};`, "CREATE UNIQUE INDEX CONCURRENTLY");
	apart(within("VACUUM a"), "VACUUM");
	apart(
		within(
			"ALTER TYPE mood ADD VALUE 'sad'",
			"ALTER TABLE a ALTER m SET DEFAULT 'sad'",
		),
		"ALTER TYPE ADD VALUE, its value used after it,",
	);
});

test("a literal is not among a statement's words, which are printed", () => {
	const form = migrationForm(
		within("UPDATE \"user\"\n  SET role = 'x' WHERE email = 'ada@example.com'"),
	);
	expect(form.form === "whole" && form.within[0]?.words).toBe(
		"UPDATE \"user\" SET role = '…' WHERE email = '…'",
	);
});

test("what undoing a transaction does not undo is told by its name, in a body too, and a COPY that only reads is not", () => {
	const outside = (statement: string) => {
		const form = migrationForm(within(statement));
		return form.form === "whole" ? actsOutside(form.within) : form.form;
	};
	expect(
		[
			"SELECT setval('s', 1)",
			"DO $$ BEGIN PERFORM pg_catalog.setval ('s', 1); END $$",
			"SELECT dblink_exec('c', 'DELETE FROM a')",
			"COPY a TO '/x'",
			"COPY a FROM '/x'",
			"ALTER SEQUENCE s RESTART",
		].map(outside),
	).toEqual(["setval", "setval", "dblink_exec", "COPY", undefined, undefined]);
});
