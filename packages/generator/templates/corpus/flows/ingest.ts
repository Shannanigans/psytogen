import {
	FlowContext,
	flow,
	JournalStore,
	type StepCost,
	stage,
	step,
	wait,
} from "@psytogen/flow";
import { encode, unheldOf, unheldWords } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { type Command, decide, isPast, type Stage } from "../decide.ts";
import type { Deps } from "../deps.ts";
import { entityId, Fact, revisionOf, versions } from "../facts.ts";
import { embed } from "../../../providers/models/gateways/embed.ts";
import { dims } from "../readModels/{{readModel}}.ts";
import { load } from "../repository.ts";
import { split } from "../split.ts";
import type { State } from "../state.ts";
// psytogen:imports

export const NAME = "{{Module}}.ingest";

export const Input = Schema.Struct({ id: Schema.String });
export type Input = typeof Input.Type;

const ATTEMPTS = 3;

const staged = (
	key: string,
	due: Exclude<Stage, "receive" | "indexed">,
	commandOf: (
		state: State,
	) => Effect.Effect<
		{ readonly command: Command; readonly cost?: StepCost },
		unknown,
		JournalStore
	>,
) =>
	Effect.gen(function* () {
		const { store } = yield* FlowContext;
		const { id, revision } = revisionOf(key);
		const entity = entityId(id);
		const { state, seq } = yield* load(id).pipe(
			Effect.provideService(JournalStore, store),
		);
		const at = state.stage;
		if (state.revision > revision || isPast(at, due)) {
			return { result: 0, reads: [entity] };
		}
		if (at !== due) {
			return yield* Effect.fail(
				new Error(`${id} is at its ${at} stage, not ${due}`),
			);
		}
		const { command, cost } = yield* commandOf(state).pipe(
			Effect.provideService(JournalStore, store),
		);
		const facts = yield* Effect.try({
			try: () => decide(state, command),
			catch: (error) => error,
		});
		yield* stage({
			entityId: entity,
			facts,
			after: seq,
			versions,
			schema: Fact,
		});
		return {
			result: facts.length,
			reads: [entity],
			...(cost === undefined ? {} : { cost }),
		};
	});

export const definition = (deps: Deps) =>
	flow(
		NAME,
		(input) =>
			Effect.gen(function* () {
				yield* step(
					"split",
					staged(input.id, "split", (state) =>
						Effect.succeed({
							command: { type: "split", chunks: split(state.text) },
						}),
					),
					{ attempts: 1, final: true },
				);
				yield* step(
					"embed",
					staged(input.id, "embed", (state) =>
						Effect.gen(function* () {
							const embedded = yield* embed(
								state.chunks.map((chunk) => chunk.text),
								"the document's chunks",
							);
							const { vectors, cost } = embedded;
							const unheld = unheldOf(
								vectors,
								state.chunks.length,
								yield* dims(),
							);
							if (unheld !== undefined) {
								return yield* Effect.fail(
									new Error(
										`${unheldWords(unheld, "{{chunk}}")}; next: ${unheld.why === "size" ? "make DIMS in providers/models/gateways/embed.ts the size {{chunk}} holds, or move {{chunk}} to the embedder's in a migration of its own, then resume the flow" : "resume the flow, its chunks embedded again"}`,
									),
								);
							}
							return {
								command: {
									type: "embed",
									model: embedded.model,
									dims: embedded.dims,
									vectors: state.chunks.map((chunk, at) => ({
										index: chunk.index,
										hash: chunk.hash,
										vector: encode(vectors[at] ?? []),
									})),
								},
								...(cost === undefined ? {} : { cost }),
							} as const;
						}),
					),
					{ attempts: ATTEMPTS },
				);
				yield* wait("pause", deps.pause);
				const chunks = yield* step(
					"index",
					staged(input.id, "index", () =>
						Effect.succeed({ command: { type: "index" } }),
					),
					{ attempts: 1, final: true },
				);
				return { id: input.id, chunks };
			}),
		{
			version: "1",
			input: Input,
			waits: { retry: { answer: "{{retryAnswer}}" } },
			migrations: {
				// psytogen:migrations
			},
		},
	);
