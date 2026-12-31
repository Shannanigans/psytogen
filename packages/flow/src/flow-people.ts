import type { PgClient } from "@effect/sql-pg";
import { Effect } from "effect";
import {
	enginePeople,
	flowMarkKey,
	flowMarksText,
	instancesRead,
	isShared,
	type MarkedFlow,
	namesSomebody,
	type Place,
	partyAt,
	placeOf,
	readByMarks,
	type Started,
	startWhose,
} from "./engine-text.js";
import { inboxed, inboxOf, segmentOf } from "./id.js";
import { joined, type StreamPeople } from "./people.js";
import type { Fact } from "./store.js";

export type MarkedFlows = ReadonlyMap<string, MarkedFlow>;

export const flowsByName = (flows: ReadonlyArray<MarkedFlow>): MarkedFlows =>
	new Map(flows.map((flow) => [flow.name, flow]));

export const startedOf = (sql: PgClient.PgClient, ids: ReadonlyArray<string>) =>
	Effect.map(
		sql<
			Started & { readonly id: string }
		>`SELECT id, flow, by FROM instances WHERE id = ANY(${[...new Set(ids)]}::text[])`,
		(rows): ReadonlyMap<string, Started> =>
			new Map(rows.map((row) => [row.id, row])),
	);

export const carriedOf = (
	sql: PgClient.PgClient,
	facts: ReadonlyArray<Pick<Fact, "entityId" | "kind" | "payload">>,
) =>
	Effect.gen(function* () {
		const carried = new Map<string, Pick<Place, "carried" | "unsaid">>();
		const unsaid: Array<string> = [];
		for (const { entityId, kind, payload } of facts) {
			if (kind !== "flow_started") continue;
			const named = startWhose(payload);
			if (named !== undefined) carried.set(entityId, { carried: named });
			else if (isShared(entityId) && segmentOf(entityId).n > 1) {
				unsaid.push(entityId);
			}
		}
		if (unsaid.length === 0) return carried;
		const inboxes = unsaid.map((id) => inboxOf(segmentOf(id).first));
		const wrote = yield* sql<{
			readonly inbox: string;
			readonly people: ReadonlyArray<string>;
		}>`SELECT entity_id AS inbox, array_agg(DISTINCT payload->>'from') AS people FROM facts
			WHERE entity_id = ANY(${inboxes}::text[]) AND kind = 'message_received'
			AND payload->>'from' LIKE 'user:%' GROUP BY entity_id`;
		for (const id of unsaid) {
			const inbox = inboxOf(segmentOf(id).first);
			const all = wrote.find((each) => each.inbox === inbox)?.people ?? [];
			carried.set(id, { carried: all, unsaid: true });
		}
		return carried;
	});

export type KnownRows = ReadonlyMap<string, Started | undefined>;

interface FlowPeople {
	readonly people: StreamPeople;
	readonly flows: ReadonlySet<string>;
}

const NOBODY: FlowPeople = { people: new Map(), flows: new Set() };

export const flowPeopleIn = (
	sql: PgClient.PgClient,
	flows: MarkedFlows,
	facts: ReadonlyArray<Fact>,
	known: KnownRows = new Map(),
) =>
	Effect.gen(function* () {
		const read = facts.filter(namesSomebody);
		if (read.length === 0) return NOBODY;
		const rows = new Map<string, Started>();
		const others: Array<string> = [];
		for (const id of read.flatMap(instancesRead)) {
			const row = known.get(id);
			if (row !== undefined) rows.set(id, row);
			else if (!known.has(id)) others.push(id);
		}
		if (others.length > 0) {
			for (const [id, row] of yield* startedOf(sql, others)) rows.set(id, row);
		}
		const carried = yield* carriedOf(sql, read);
		const marking = new Set<string>();
		const each = read.flatMap((fact) => {
			const row = rows.get(
				segmentOf(inboxed(fact.entityId) ?? fact.entityId).first,
			);
			const flow = row && flows.get(row.flow);
			const marked =
				partyAt(fact.entityId) === undefined && readByMarks(fact.payload);
			if (row !== undefined && marked) marking.add(row.flow);
			return row !== undefined &&
				flow === undefined &&
				marked &&
				fact.kind !== "flow_started"
				? []
				: [
						[
							fact.entityId,
							enginePeople(fact.payload, {
								...placeOf(fact.entityId, flow, row?.by, rows),
								...carried.get(fact.entityId),
							}),
						] as const,
					];
		});
		return { people: joined(each), flows: marking } satisfies FlowPeople;
	});

export const beginFlows = (
	sql: PgClient.PgClient,
	flows: MarkedFlows,
	names: ReadonlyArray<string>,
	starting: ReadonlyArray<string>,
) =>
	Effect.gen(function* () {
		const texts = names.map((name) => {
			const flow = flows.get(name);
			return flow === undefined ? "" : flowMarksText(flow);
		});
		yield* sql`INSERT INTO person_marks (kind, marks)
			SELECT k.kind, k.marks FROM unnest(${names.map(flowMarkKey)}::text[],
				${texts}::text[], ${[...names]}::text[]) AS k (kind, marks, flow)
			WHERE k.marks <> '' AND NOT EXISTS (SELECT 1 FROM instances AS i
				WHERE i.flow = k.flow AND i.id <> ALL(${[...starting]}::text[]))
			ON CONFLICT (kind) DO NOTHING`;
		yield* sql`DELETE FROM person_marks AS m
			USING unnest(${names.map(flowMarkKey)}::text[], ${texts}::text[]) AS k (kind, marks)
			WHERE m.kind = k.kind AND m.marks <> k.marks`;
	});
