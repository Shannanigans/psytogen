import { Cause, Effect } from "effect";
import { describeFailure } from "./describe.js";
import type { ReactionInput } from "./door.js";
import type { FeedReader } from "./feed.js";
import { startOf } from "./flow.js";
import { addressedTo, BadFlowId, flowIdProblem, flowOn, userOf } from "./id.js";
import type { AnyFlow } from "./runner.js";
import { type Fact, StaleWrite, type Store } from "./store.js";

const MESSAGE = "message_received";

export const reactionId = (
	flow: string,
	fact: Pick<Fact, "entityId" | "seq">,
): string => flowOn(flow, `${fact.entityId}@${fact.seq}`);

const handed = (fact: Fact): boolean =>
	fact.kind !== MESSAGE || userOf(addressedTo(fact)) !== undefined;

const react = (
	store: Store,
	flow: AnyFlow,
	fact: Fact,
): Effect.Effect<void, unknown> =>
	Effect.suspend(() => {
		const id = reactionId(flow.name, fact);
		const reason = flowIdProblem(id);
		if (reason !== undefined) return Effect.fail(new BadFlowId({ id, reason }));
		const input: ReactionInput = {
			entityId: fact.entityId,
			seq: fact.seq,
			kind: fact.kind,
		};
		return startOf(`reaction ${id}`, id, {
			flow: flow.name,
			input,
			takes: flow.input,
			version: flow.version,
		}).pipe(
			Effect.flatMap((start) =>
				store.append([{ entityId: id, facts: [start], after: 0 }]),
			),
			Effect.asVoid,
			Effect.catchIf(
				(error): error is StaleWrite => error instanceof StaleWrite,
				() => Effect.void,
			),
		);
	});

export const reactionsOf = (
	store: Store,
	flows: ReadonlyArray<AnyFlow>,
): FeedReader[] =>
	flows.flatMap((flow) =>
		flow.on === undefined
			? []
			: [
					{
						name: flow.name,
						kinds: flow.on,
						from: "now",
						take: (_sql, facts) =>
							Effect.forEach(
								facts.filter(handed),
								(fact) => react(store, flow, fact),
								{ discard: true },
							).pipe(
								Effect.tapCause((cause) =>
									Effect.sync(() =>
										console.error(
											`reaction ${flow.name}: ${describeFailure(Cause.squash(cause))}`,
										),
									),
								),
							),
					},
				],
	);
