import { JournalStore, readFact, repository } from "@psytogen/flow";
import type { HeldAsked, HeldPage } from "@psytogen/runtime";
import { Effect } from "effect";
import { entityId, Fact, upcast, versions } from "./facts.ts";

const PROOF =
	"which policies they accepted, and when, is kept as proof: it names them by their id and holds no text of theirs";

const held = (
	person: string,
	range?: { readonly after: number; readonly upTo: number },
) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		return yield* Effect.orDie(store.load(entityId(person), range));
	});

/** What an erasure keeps of `person`'s answers to the policies: all of them. */
export const keepAcceptances = repository((person: string) =>
	Effect.map(held(person), (facts) =>
		facts.length === 0
			? undefined
			: { kept: [{ id: entityId(person), why: PROOF }] },
	),
);

export const exportAcceptances = repository(
	(
		person: string,
		{ after, limit }: HeldAsked,
	): Effect.Effect<HeldPage, never, JournalStore> => {
		const from = /^\d{1,9}$/.test(after ?? "") ? Number(after) : 0;
		return Effect.map(
			held(person, { after: from, upTo: from + limit }),
			(page) => {
				const last = page.at(-1);
				return {
					items: page.flatMap((fact) => {
						const read = readFact(fact, Fact, { versions, upcast });
						if (read === undefined) return [];
						const { type, at, person: _, ...data } = read;
						return [{ id: entityId(person), what: type, at, data }];
					}),
					...(last === undefined || page.length < limit
						? {}
						: { next: String(last.seq) }),
				};
			},
		);
	},
);
