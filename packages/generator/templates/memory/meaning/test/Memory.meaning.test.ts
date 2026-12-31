import {
	JournalStore,
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { encode, memoryOf } from "@psytogen/runtime";
import { Effect, type Scope } from "effect";
import { describe, expect, test } from "vitest";
import {
	entityId,
	type Fact,
	versions,
} from "../../src/modules/Memory/facts.ts";
import { search } from "../../src/modules/Memory/memory.ts";
import {
	dims,
	nearest,
} from "../../src/modules/Memory/readModels/meaningIndex.ts";
import {
	rebuilds,
	registration,
} from "../../src/modules/Memory/registration.ts";
import { DIMS } from "../../src/providers/models/gateways/embed.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";

const MODEL = "test-embedder";

const DAY = "2026-12-21";

const BEFORE = "2026-12-05";

const toward = (near: number): number[] => {
	const values = new Array<number>(DIMS).fill(0);
	values[0] = near;
	values[1] = Math.sqrt(1 - near * near);
	return values;
};

const kept = (agent: string, party: string, text: string, day = DAY): Fact => ({
	type: "MemoryKept",
	agent,
	party,
	day,
	flow: `agent:${agent}`,
	at: `${day}T09:00:00.000Z`,
	said: [{ by: "person", text }],
	calls: [],
});

const said = (
	agent: string,
	party: string,
	text: string,
	vector: number[] | null,
	chunk = 1,
	model: string | null = vector === null ? null : MODEL,
): Fact[] => [
	kept(agent, party, text),
	{
		type: "MemoryIndexed",
		agent,
		party,
		day: DAY,
		model,
		dims: vector === null ? null : DIMS,
		encoding: "f16",
		items: [
			{
				chunk,
				by: "person",
				text,
				vector: vector === null ? null : encode(vector),
			},
		],
	},
];

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(projected(yield* postgresStore(url), [registration]));
			}),
		),
	);
}

describe("memory by meaning, on pgvector", () => {
	test("the tables hold vectors of DIMS values; by meaning alone one party's items in an agent's memories are answered, nearest first and placed as search places them, never another party's or agent's, nearer or of the same text; an item with no vector, and a day kept before the embedder, are found by search's words and not by meaning; a day's new model clears its older vectors; the rebuild re-creates the rows", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const keep = (
						agent: string,
						party: string,
						facts: Fact[],
						day = DAY,
					) =>
						store.append([
							{
								entityId: entityId(memoryOf({ agent, party, day })),
								facts,
								versions,
							},
						]);
					yield* keep(
						"support",
						"user:bob",
						said("support", "user:bob", "ada's parcel", toward(1)),
					);
					yield* keep(
						"billing",
						"user:ada",
						said("billing", "user:ada", "billing parcel", toward(1)),
					);
					yield* keep(
						"support",
						"user:ada",
						said("support", "user:ada", "ada's parcel", toward(0.6)),
					);
					yield* keep(
						"support",
						"user:ada",
						said("support", "user:ada", "a parcel unembedded", null, 2),
					);
					yield* keep(
						"support",
						"user:ada",
						said("support", "user:ada", "ada's box", toward(0.5), 3),
					);
					yield* keep(
						"support",
						"user:ada",
						[kept("support", "user:ada", "my parcel never came", BEFORE)],
						BEFORE,
					);
					yield* keep(
						"agent:support",
						"user:ada",
						said("agent:support", "user:ada", "ada's crate", toward(0.4)),
					);
					const asked = {
						agents: ["support", "agent:support"],
						party: "user:ada",
						from: "2026-12-01",
						to: DAY,
					};
					const onStore = Effect.provideService(JournalStore, store);
					expect(yield* dims().pipe(onStore)).toBe(DIMS);
					const found = yield* nearest({
						...asked,
						k: 10,
						vector: toward(1),
						model: MODEL,
					}).pipe(onStore);
					expect(
						found.map(({ day, by, text, place }) => [
							day,
							by,
							text,
							place.kind,
							place.n,
						]),
					).toEqual([
						[DAY, "person", "ada's parcel", "said", 1],
						[DAY, "person", "ada's box", "said", 3],
						[DAY, "person", "ada's crate", "said", 1],
					]);
					const words = yield* search({
						...asked,
						query: "parcel",
						after: undefined,
						k: 10,
					}).pipe(onStore);
					expect(words.map((each) => each.text).sort()).toEqual([
						"a parcel unembedded",
						"ada's parcel",
						"my parcel never came",
					]);
					expect(
						words.find((each) => each.text === "ada's parcel")?.place,
					).toMatchObject({ day: DAY, kind: "said", n: 1 });
					const folded =
						yield* store.sql`SELECT document_id, chunk, text, embedding::text FROM meaning_chunk ORDER BY document_id, chunk`;
					const entry = rebuilds.meaningIndex;
					if (entry === undefined)
						throw new Error("no rebuild entry meaningIndex");
					yield* store.sql`UPDATE meaning_chunk SET text = 'edited by hand'`;
					yield* rebuildReadModel(store, entry);
					expect(
						yield* store.sql`SELECT document_id, chunk, text, embedding::text FROM meaning_chunk ORDER BY document_id, chunk`,
					).toEqual(folded);
					yield* keep(
						"support",
						"user:ada",
						said("support", "user:ada", "moved", toward(1), 4, "another"),
					);
					const left =
						yield* store.sql`SELECT chunk FROM meaning_chunk WHERE document_id = ${entityId(memoryOf({ agent: "support", party: "user:ada", day: DAY }))} AND embedding IS NOT NULL`;
					expect(left).toEqual([{ chunk: 4 }]);
				}),
			),
		);
	});
});
