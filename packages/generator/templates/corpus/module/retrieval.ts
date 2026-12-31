import {
	flowFactOf,
	JournalStore,
	readFact,
	repository,
	type Fact as Stored,
	type StoreReads,
	visible,
} from "@psytogen/flow";
import {
	type Candidate,
	nearestIn,
	rankedByCosine,
	type Source,
} from "@psytogen/runtime";
import { Context, Effect, Schema } from "effect";
import { FOUND, isFound } from "./decide.ts";
import { documentId, entityId, Fact, upcast, versions } from "./facts.ts";
import { fold } from "./repository.ts";
import { admits, NONE, type ReadIn, Scope } from "./scope.ts";
import { initial } from "./state.ts";

export interface Retrieved {
	readonly query: string;
	readonly sources: readonly Source[];
}

export interface Search {
	readonly text: string;
	readonly vector: readonly number[];
	readonly model: string;
	readonly k: number;
	readonly scope: Scope;
}

const embeddedIn = (held: ReadonlyArray<Stored>) =>
	held.flatMap((fact) => {
		const read = readFact(fact, Fact, { versions, upcast });
		return read?.type === "{{Module}}Embedded" ? [read] : [];
	});

const candidatesIn = (
	store: StoreReads,
	documents: ReadonlyArray<string>,
	{ model, scope }: Search,
) =>
	Effect.gen(function* () {
		const found: Candidate[] = [];
		for (const document of documents) {
			const held = visible(yield* Effect.orDie(store.load(entityId(document))));
			const state = held.reduce(fold, initial);
			const seq = held.at(-1)?.seq ?? 0;
			if (!isFound(state.stage) || !admits(scope, state.by ?? undefined)) {
				continue;
			}
			const embedded = embeddedIn(held).at(-1);
			if (embedded?.model !== model) continue;
			for (const each of embedded.chunks) {
				const chunk = state.chunks[each.index];
				if (chunk === undefined) continue;
				found.push({
					document,
					chunk: each.index,
					seq,
					text: chunk.text,
					vector: each.vector,
				});
			}
		}
		return found;
	});

const MemoryIndex = Context.Reference<ReadonlyArray<string> | undefined>(
	"{{Module}}/MemoryIndex",
	{ defaultValue: () => undefined },
);

export const memoryIndex =
	(documents: ReadonlyArray<string>) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.provideService(effect, MemoryIndex, documents);

export const nearest = repository((search: Search) =>
	Effect.gen(function* () {
		const { text, vector, model, k, scope } = search;
		if (scope.documents === "none") return [];
		const documents = yield* MemoryIndex;
		if (documents !== undefined && documents.length > 0) {
			const store: StoreReads = yield* JournalStore;
			const candidates = yield* candidatesIn(store, documents, search);
			return rankedByCosine(candidates, vector, k);
		}
		const rows = yield* nearestIn(
			{ index: "{{index}}", chunk: "{{chunk}}" },
			{
				text,
				vector,
				model,
				k,
				found: FOUND,
				...(scope.documents === "owned" ? { by: scope.by } : {}),
			},
		);
		return rows.map((row) => ({
			document: documentId(row.document),
			chunk: row.chunk,
			seq: row.seq,
			score: row.score,
			text: row.text,
		}));
	}),
);

export const readIn = repository(
	(id: string | undefined): Effect.Effect<ReadIn, never, JournalStore> =>
		Effect.gen(function* () {
			if (id === undefined) return { agent: false };
			const store: StoreReads = yield* JournalStore;
			const [first] = yield* Effect.orDie(
				store.load(id, { after: 0, upTo: 1 }),
			);
			const read = first === undefined ? undefined : flowFactOf(first);
			if (first === undefined || read?.kind !== "flow_started") {
				return { agent: false };
			}
			const agent = read.cut !== undefined;
			const input: unknown = first.payload.input;
			if (typeof input !== "object" || input === null || !("scope" in input)) {
				return { agent };
			}
			const recorded = Schema.decodeUnknownResult(Scope)(input.scope);
			return {
				agent,
				within: recorded._tag === "Success" ? recorded.success : NONE,
			};
		}),
);
