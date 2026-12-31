import {
	type JournalStore,
	type PostgresStore,
	type Projection,
	query,
	readFact,
	repository,
	type Fact as Stored,
} from "@psytogen/flow";
import { Effect } from "effect";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { nextOf, type Page, type Paged } from "../../Journal/page.ts";
import { Fact, upcast, versions } from "../facts.ts";
import { acceptancesReadModel } from "../readModels.ts";
import { type Held, next } from "../repository.ts";

export type Row = Prisma.AcceptancesUncheckedCreateInput;

export type AnswerRow = Prisma.AcceptanceAnswersUncheckedCreateInput;

type Sql = PostgresStore["sql"];

export function row(held: Held): Row {
	return { id: held.id, seq: held.seq, state: held.state };
}

export function answers(held: Held): AnswerRow[] {
	const { person } = held.state;
	if (person === null) return [];
	const given = held.state.answers.filter(
		(each) => each.standing !== "declined",
	);
	return given.map((each) => ({
		acceptance_id: held.id,
		person,
		policy: each.policy,
		version: each.version,
		standing: each.standing,
		hash: each.hash,
		at: each.at,
		withdrawn_at: each.standing === "withdrawn" ? each.withdrawnAt : null,
	}));
}

function save(sql: Sql, held: Held) {
	return Effect.gen(function* () {
		const values = row(held);
		const columns = { ...values, state: sql.json(values.state) };
		const moved =
			yield* sql`INSERT INTO "acceptances" ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE "acceptances".seq < EXCLUDED.seq RETURNING id`;
		if (moved.length === 0) return;
		yield* sql`DELETE FROM acceptance_answers WHERE acceptance_id = ${values.id}`;
		const given = answers(held);
		if (given.length > 0) {
			yield* sql`INSERT INTO acceptance_answers ${sql.insert(given)}`;
		}
	});
}

export function projectAcceptances(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					if (readFact(fact, Fact, { versions, upcast }) === undefined) return;
					const [held] =
						yield* sql<Held>`SELECT id, seq, state FROM "acceptances" WHERE id = ${fact.entityId}`;
					const folded = next(held, fact);
					if (folded !== undefined) yield* save(sql, folded);
				}),
			{ discard: true },
		);
}

export type Listed = Omit<AnswerRow, "acceptance_id">;

export const listAcceptances = repository(
	(
		of: { readonly policy: string; readonly version: number },
		page: Page,
	): Effect.Effect<Paged<Listed>, never, JournalStore> =>
		Effect.gen(function* () {
			const rows = yield* query(
				(sql) =>
					sql<
						Listed & { id: string }
					>`SELECT acceptance_id AS id, person, policy, version, standing, hash, at, withdrawn_at FROM acceptance_answers WHERE policy = ${of.policy} AND version = ${of.version} AND acceptance_id > ${page.before ?? ""} ORDER BY acceptance_id LIMIT ${page.limit}`,
			);
			return {
				items: rows.map(({ id: _id, ...answer }) => answer),
				...nextOf(rows, page.limit),
			};
		}),
);

export const rebuildAcceptances = {
	readModel: acceptancesReadModel,
	kinds: Object.keys(versions),
	refold: (sql: Sql, facts: ReadonlyArray<Stored>) =>
		Effect.gen(function* () {
			const folded = new Map<string, Held>();
			for (const fact of facts) {
				const held = next(folded.get(fact.entityId), fact);
				if (held !== undefined) folded.set(fact.entityId, held);
			}
			for (const held of folded.values()) yield* save(sql, held);
			return folded.size;
		}),
};
