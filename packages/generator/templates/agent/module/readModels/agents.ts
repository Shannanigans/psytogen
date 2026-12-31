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
import { MOST, type Page, type Paged } from "../../Journal/page.ts";
import { entityId, Fact, upcast, versions } from "../facts.ts";
import { agentsReadModel } from "../readModels.ts";
import { type Held, next } from "../repository.ts";
import { type Standing, type State, standingOf } from "../state.ts";

export type Row = Prisma.AgentsUncheckedCreateInput;

export type ToolRow = Prisma.AgentToolsUncheckedCreateInput;

export type DelegateRow = Prisma.AgentDelegatesUncheckedCreateInput;

type Sql = PostgresStore["sql"];

export function row(held: Held): Row {
	return {
		id: held.id,
		seq: held.seq,
		state: held.state,
		persona: held.state.persona,
		model: held.state.model,
		by: held.state.by ?? "",
		retired: held.state.retired,
	};
}

export function tools(held: Held): ToolRow[] {
	return held.state.tools.map((tool) => ({ agent_id: held.id, tool }));
}

export function delegates(held: Held): DelegateRow[] {
	return held.state.delegates.map((name) => ({
		agent_id: held.id,
		delegate_id: entityId(name),
	}));
}

function save(sql: Sql, held: Held) {
	return Effect.gen(function* () {
		const values = row(held);
		const columns = { ...values, state: sql.json(values.state) };
		const moved =
			yield* sql`INSERT INTO agents ${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET ${sql.update(columns, ["id"])} WHERE agents.seq < EXCLUDED.seq RETURNING id`;
		if (moved.length === 0) return;
		yield* sql`DELETE FROM agent_tools WHERE agent_id = ${values.id}`;
		const toolRows = tools(held);
		if (toolRows.length > 0) {
			yield* sql`INSERT INTO agent_tools ${sql.insert(toolRows)}`;
		}
		yield* sql`DELETE FROM agent_delegates WHERE agent_id = ${values.id}`;
		const delegateRows = delegates(held);
		if (delegateRows.length > 0) {
			yield* sql`INSERT INTO agent_delegates ${sql.insert(delegateRows)}`;
		}
	});
}

export function projectAgents(sql: Sql): Projection {
	return (written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					if (readFact(fact, Fact, { versions, upcast }) === undefined) return;
					const [held] =
						yield* sql<Held>`SELECT id, seq, state FROM agents WHERE id = ${fact.entityId}`;
					const folded = next(held, fact);
					if (folded !== undefined) yield* save(sql, folded);
				}),
			{ discard: true },
		);
}

export interface Listed {
	id: string;
	standing: Standing;
	model: string;
	role: string | null;
	tools: readonly string[];
	delegates: readonly string[];
	callers: readonly string[];
	by: string | null;
	seq: number;
}

const listed = ({ seq, state }: Held): Listed => ({
	id: state.id ?? "",
	standing: standingOf(state),
	model: state.model,
	role: state.role,
	tools: state.tools,
	delegates: state.delegates,
	callers: state.callers,
	by: state.by,
	seq,
});

export const listAgents = repository(
	(
		page: Page,
		shown?: (state: State) => boolean,
	): Effect.Effect<Paged<Listed>, never, JournalStore> =>
		Effect.gen(function* () {
			const { before, limit } = page;
			if (shown !== undefined && before !== undefined) {
				const [at] = yield* query(
					(sql) =>
						sql<Held>`SELECT id, seq, state FROM agents WHERE id = ${before}`,
				);
				if (at === undefined || !shown(at.state)) return { items: [] };
			}
			const read = shown === undefined ? limit : MOST;
			const items: Listed[] = [];
			let after = before ?? "";
			for (;;) {
				const rows = yield* query(
					(sql) =>
						sql<Held>`SELECT id, seq, state FROM agents WHERE id > ${after} ORDER BY id LIMIT ${read}`,
				);
				for (const held of rows) {
					if (shown !== undefined && !shown(held.state)) continue;
					items.push(listed(held));
					if (items.length === limit) return { items, next: held.id };
				}
				const last = rows.at(-1);
				if (last === undefined || rows.length < read) return { items };
				after = last.id;
			}
		}),
);

export const rebuildAgents = {
	readModel: agentsReadModel,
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
