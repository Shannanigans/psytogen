import {
	anyone,
	currentSegment,
	inboxOf,
	JournalStore,
	NoSuchFlow,
	RETRY,
	repository,
	stageSignal,
	type WaitAnswer,
} from "@psytogen/flow";
import { Effect } from "effect";

export type Retries = Readonly<Record<string, string>>;

export const RESUMES = anyone;

export const retried = repository((flowId: string, retries: Retries) =>
	Effect.gen(function* () {
		const store = yield* JournalStore;
		const segment = yield* currentSegment(store, flowId);
		const row = yield* store.instance(segment);
		if (row === undefined) {
			return yield* Effect.fail(
				new NoSuchFlow({ id: flowId, flow: "any flow" }),
			);
		}
		const after = yield* store.highest(inboxOf(flowId));
		const answer = Object.hasOwn(retries, row.flow)
			? retries[row.flow]
			: undefined;
		yield* stageSignal(
			{
				name: row.flow,
				waits:
					answer === undefined
						? {}
						: { [RETRY]: { answer: answer as WaitAnswer } },
			},
			segment,
			RETRY,
			{},
			{ admits: RESUMES },
		);
		return { segment, after };
	}),
);
