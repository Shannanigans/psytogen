const ENDS_WITH_IT = `-- Prisma's record of this migration ends in the migration's own transaction:
-- one that is still open left nothing of it.
`;

const endOf = (name: string) => {
	const quoted = name.replaceAll("'", "''");
	return `DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    UPDATE _prisma_migrations SET finished_at = now()
      WHERE migration_name = '${quoted}'
        AND finished_at IS NULL AND rolled_back_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prisma has no record of ${quoted.replaceAll("%", "%%")} begun; next: let Prisma apply it, its directory of that name';
    END IF;
  END IF;
END $$`;
};

export const framedMigration = (name: string, sql: string): string =>
	`BEGIN;\n\n${ENDS_WITH_IT}${endOf(name)};\n\n${sql.trimEnd()}\n\nCOMMIT;\n`;

export const sameButFrame = (a: string, b: string): boolean =>
	unframed(a) === unframed(b);

const unframed = (text: string): string =>
	text
		.replace(/^BEGIN;\n\n([\s\S]*)\n\nCOMMIT;\n$/, "$1")
		.replace(
			/^-- Prisma's record [\s\S]*?\nDO \$\$ [\s\S]*?\nEND \$\$;\n\n/,
			"",
		)
		.trimEnd();

type Statement = {
	readonly text: string;
	readonly words: string;
};

const TOKEN =
	/--[^\n]*|\/\*|(?<![\w$\u0080-\uffff])[eE]'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(?<![\w$\u0080-\uffff])\$((?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?)\$[\s\S]*?\$\1\$|;|[\s\S]/g;

const commentEnd = (sql: string, at: number): number => {
	const edges = /\/\*|\*\//g;
	edges.lastIndex = at;
	let open = 0;
	for (let edge = edges.exec(sql); edge !== null; edge = edges.exec(sql)) {
		open += edge[0] === "/*" ? 1 : -1;
		if (open === 0) return edges.lastIndex;
	}
	return sql.length;
};

const statementsOf = (sql: string): Statement[] => {
	const statements: Statement[] = [];
	let text = "";
	let words = "";
	const end = () => {
		if (text.trim() !== "")
			statements.push({
				text: text.trim(),
				words: words.replace(/\s+/g, " ").trim(),
			});
		text = "";
		words = "";
	};
	const tokens = new RegExp(TOKEN);
	for (let found = tokens.exec(sql); found !== null; found = tokens.exec(sql)) {
		const [token] = found;
		const inBody =
			/\bBEGIN\s+ATOMIC\b/i.test(words) && !/;\s*END\s*$/i.test(words);
		if (token === ";" && !inBody) {
			end();
			continue;
		}
		const comment = token === "/*" || token.startsWith("--");
		if (token === "/*") tokens.lastIndex = commentEnd(sql, found.index);
		text += comment ? " " : token;
		words += comment
			? " "
			: token.length > 1
				? token.startsWith('"')
					? token
					: "'…'"
				: token;
	}
	end();
	return statements;
};

const ENDS_A_TRANSACTION =
	/^(?:BEGIN|START TRANSACTION|COMMIT|END|ABORT|ROLLBACK(?! (?:WORK |TRANSACTION )?TO\b)|PREPARE TRANSACTION)\b/i;

const RUNS_IN_NONE =
	/^(?:CREATE (?:UNIQUE )?INDEX CONCURRENTLY|DROP INDEX CONCURRENTLY|REINDEX\b.* CONCURRENTLY|REINDEX (?:\([^)]*\) )?(?:SCHEMA|DATABASE|SYSTEM)|ALTER TABLE .* DETACH PARTITION .* CONCURRENTLY|VACUUM|(?:CREATE|DROP) (?:DATABASE|TABLESPACE)|ALTER SYSTEM)\b/i;

const ACTS_OUTSIDE =
	/\b(setval|dblink\w*|pg_terminate_backend|pg_cancel_backend|lo_export)\s*\(|^(COPY)\b[\s\S]*\b(?:TO|PROGRAM)\b/i;

export const actsOutside = (within: readonly Statement[]): string | undefined =>
	within.flatMap(({ text }) => {
		const found = ACTS_OUTSIDE.exec(text);
		return found?.[1] ?? found?.[2] ?? [];
	})[0];

const valueAdded = ({ text }: Statement): string | undefined =>
	/^ALTER\s+TYPE\s[\s\S]*?\sADD\s+VALUE\s+(?:IF\s+NOT\s+EXISTS\s+)?('(?:[^']|'')*')/i.exec(
		text,
	)?.[1];

export type MigrationForm =
	| {
			readonly form: "whole";
			readonly within: readonly Statement[];
	  }
	| { readonly form: "loose"; readonly statements: number }
	| {
			readonly form: "apart";
			readonly within: readonly Statement[];
			readonly statement: string;
			readonly alone: boolean;
	  };

export const migrationForm = (sql: string): MigrationForm => {
	const all = statementsOf(sql);
	const between =
		all.length > 1 &&
		/^BEGIN$/i.test(all[0]?.words ?? "") &&
		/^COMMIT$/i.test(all.at(-1)?.words ?? "");
	const own = between ? all.slice(1, -1) : all;
	const ends = own.some(({ words }) => ENDS_A_TRANSACTION.test(words));
	const within = between && !ends ? own : [];
	const none = own.flatMap(
		({ words }) => RUNS_IN_NONE.exec(words)?.[0].toUpperCase() ?? [],
	)[0];
	const used = own.some((each, at) => {
		const value = valueAdded(each);
		return (
			value !== undefined &&
			own.slice(at + 1).some(({ text }) => text.includes(value))
		);
	});
	if (none !== undefined || used) {
		return {
			form: "apart",
			within,
			statement: none ?? "ALTER TYPE ADD VALUE, its value used after it,",
			alone: all.length === 1,
		};
	}
	return own.length > 1 && within.length === 0
		? { form: "loose", statements: own.length }
		: { form: "whole", within };
};

/** Of such a migration that Prisma records as begun and not ended, once its transaction is over, nothing is left. */
export const endsItsRecord = (name: string, sql: string): boolean => {
	const form = migrationForm(sql);
	return (
		form.form !== "loose" &&
		form.within[0]?.text === endOf(name) &&
		actsOutside(form.within) === undefined
	);
};

const endsARecord = (statements: readonly Statement[]): boolean =>
	statements.some(({ text }) =>
		/^DO\b[\s\S]*\b_prisma_migrations\b/.test(text),
	);

export const endsTooSoon = (sql: string): boolean => {
	const form = migrationForm(sql);
	return (
		endsARecord(statementsOf(sql)) &&
		!(form.form !== "loose" && endsARecord(form.within))
	);
};

export const statesNothing = (sql: string): boolean =>
	statementsOf(sql).length === 0;
