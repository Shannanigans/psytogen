import {
	Bill,
	type Bound,
	calledAt,
	costedAt,
	describeFailure,
	type Rate,
	recordCalls,
	type Store,
	type Usage,
} from "@psytogen/flow";
import { Cause, Effect } from "effect";

const REASON = "a call its caller did not report";

let held: Store | undefined;

export const useCallStore = (store: Store | undefined): void => {
	held = store;
};

export const recorded = <A extends { readonly usage: Usage }, E, R>(
	call: Effect.Effect<A, E, R>,
	of: {
		readonly bound?: Bound | undefined;
		readonly rate?: Rate | undefined;
	},
): Effect.Effect<A, E, R> =>
	Effect.gen(function* () {
		const at = yield* calledAt;
		const answer = yield* call;
		const { bound, rate } = of;
		const cost = costedAt(answer.usage, { reason: REASON, at, bound, rate });
		const bill = yield* Bill;
		if (bill !== undefined && bill.closed !== true) {
			bill.open = [...bill.open, { type: "answer_lost", cost, noted: true }];
		} else if (held !== undefined) {
			yield* recordCalls(held, {}, [cost]).pipe(
				Effect.catchCause((cause) =>
					Effect.logError(
						`a call of ${cost.answered} (${cost.input} input and ${cost.output} output tokens) is not recorded: ${describeFailure(Cause.squash(cause))}`,
					),
				),
				Effect.uninterruptible,
			);
		}
		return answer;
	});
