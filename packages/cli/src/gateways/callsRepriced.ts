import {
	currentSegment,
	gateway,
	MODEL_CALLED,
	type PartyId,
	refuse,
	reprice,
	repriceCall,
	segmentsOf,
} from "@psytogen/flow";
import { Effect } from "effect";
import {
	NO_FLOW,
	openJournal,
	UNREADABLE_NEXT,
	unreadableLine,
} from "../journal-read.js";
import { type AdapterFiles, adapterRates } from "../pipeline.js";
import { tellProgress } from "../progress.js";
import { type RepriceAnswer, type RepriceAsked, tally } from "../reprice.js";

const instant = (value: string | undefined) =>
	value === undefined ? undefined : new Date(value);

export const callsRepriced = gateway(
	(
		databaseUrl: string,
		project: AdapterFiles,
		{
			flowId,
			seq,
			credits,
			since,
			until,
			model,
			adapter,
			reason,
			by: person,
		}: RepriceAsked,
	) => {
		const held = adapterRates(project);
		const by = person as PartyId | undefined;
		const rateOf = (bound: Parameters<typeof held>[0]) =>
			Effect.tryPromise({ try: () => held(bound), catch: String }).pipe(
				Effect.catch((why) =>
					refuse(
						`${bound.adapter} cannot be read: ${why}`,
						"mend it, then reprice again",
						"unavailable",
					),
				),
			);
		let written = 0;
		const stopped = (reason: string, next: string) =>
			refuse(
				written === 0 ? reason : `${reason}; corrected before it: ${written}`,
				written === 0 ? next : `${next}, then reprice again`,
				"unavailable",
			);
		return Effect.scoped(
			Effect.gen(function* () {
				const store = yield* openJournal(databaseUrl);
				const isFlow =
					flowId !== undefined && (yield* store.instance(flowId)) !== undefined;
				if (
					flowId !== undefined &&
					!isFlow &&
					!(yield* store.load(flowId)).some(({ kind }) => kind === MODEL_CALLED)
				) {
					return yield* refuse(
						NO_FLOW.reason(flowId),
						NO_FLOW.next,
						"not found",
					);
				}
				const calls = tally();
				if (flowId !== undefined && seq !== undefined) {
					const call = yield* repriceCall(
						store,
						{ id: flowId, seq },
						credits === undefined ? { rateOf } : { credits },
						reason,
						by,
					);
					if (call === undefined) {
						return yield* refuse(
							`${flowId} records no model call's cost at seq ${seq}`,
							"name the seq of a fact that holds a cost, as psytogen trace shows it",
							"not found",
						);
					}
					const { was = 0, found, corrected } = call;
					const now = "now" in found ? found.now : was;
					if ("not" in found || now !== call.was) calls.add(call);
					return {
						...calls.held,
						read: 1,
						was,
						now,
						corrected,
					} satisfies RepriceAnswer;
				}
				const totals = yield* reprice(
					store,
					{
						rateOf,
						ids:
							flowId === undefined
								? undefined
								: isFlow
									? segmentsOf(yield* currentSegment(store, flowId))
									: [flowId],
						since: instant(since),
						until: instant(until),
						model,
						adapter,
						apply: reason,
						by,
						wrote: (corrections) => {
							tellProgress({ done: corrections - written, refused: 0 });
							written = corrections;
						},
					},
					(call) => Effect.sync(() => calls.add(call)),
				);
				return { ...calls.held, ...totals } satisfies RepriceAnswer;
			}).pipe(
				Effect.catchTags({
					StaleWrite: ({ entityId }) =>
						stopped(
							`${entityId} moved each time its cost was corrected`,
							"wait until it rests",
						),
					StoreError: (failure) =>
						stopped(unreadableLine(failure, databaseUrl), UNREADABLE_NEXT),
				}),
			),
		);
	},
	{ sends: true, reaches: "Postgres" },
);
