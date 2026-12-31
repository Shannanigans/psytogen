import {
	flowOn,
	JournalStore,
	type PartyId,
	repository,
	type StoreReads,
	startIdProblem,
} from "@psytogen/flow";
import { followSegments, type Segment, segmentAt } from "@psytogen/runtime";
import { Effect, Stream } from "effect";
import { registeredFlow } from "../../providers/offers/offers.ts";
import { navigate, navigationOf } from "../../providers/pages/navigate.ts";
import { holdingIn } from "./registry.ts";

export const starterAt = repository(
	(
		eventId: string | undefined,
	): Effect.Effect<
		{ readonly by: PartyId | undefined } | undefined,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const at = eventId === undefined ? undefined : segmentAt(eventId);
			const row =
				at === undefined ? undefined : yield* Effect.orDie(store.instance(at));
			return row === undefined ? undefined : { by: row.by };
		}),
);

export const watchFlow = repository(
	(flow: string, id: string, after?: string | undefined) =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const at = flowOn(flow, id);
			const none: Stream.Stream<Segment> = Stream.empty;
			if (startIdProblem(at) !== undefined) return none;
			if ((yield* Effect.orDie(store.instance(at))) === undefined) {
				yield* Effect.orDie(Stream.runHead(store.subscribe(at, { from: 0 })));
			}
			return followSegments(
				store,
				flow,
				id,
				{ holdingIn, definitionOf: registeredFlow, navigate, navigationOf },
				after,
			);
		}),
);
