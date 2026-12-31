import { Context, Effect, PubSub, Stream } from "effect";
import {
	ending,
	type FlowWait,
	lifecycleOf,
	type Shown,
	waitOf,
} from "./lifecycle.js";
import { endedAs, type InstanceState } from "./states.js";
import { type Fact, type Store, type StoreError, visible } from "./store.js";

export interface ProgressEvent {
	readonly flow: string;
	readonly step: string;
	readonly text: string;
}

export type FlowEvent =
	| { readonly type: "fact"; readonly fact: Fact }
	| { readonly type: "progress"; readonly step: string; readonly text: string };

export const Progress = Context.Reference<
	((event: ProgressEvent) => Effect.Effect<void>) | undefined
>("@psytogen/flow/Progress", { defaultValue: () => undefined });

export interface Followers {
	publish(event: ProgressEvent): Effect.Effect<void>;
	follow(flowId: string): Stream.Stream<FlowEvent>;
	flows(): ReadonlyArray<string>;
}

interface Entry {
	readonly hub: PubSub.PubSub<ProgressEvent>;
	count: number;
}

export const followers = (): Followers => {
	const entries = new Map<string, Entry>();
	return {
		publish: (event) =>
			Effect.suspend(() => {
				const entry = entries.get(event.flow);
				return entry === undefined
					? Effect.void
					: PubSub.publish(entry.hub, event).pipe(Effect.asVoid);
			}),
		follow: (flowId) =>
			Stream.unwrap(
				Effect.gen(function* () {
					const entry = yield* Effect.acquireRelease(
						Effect.gen(function* () {
							let held = entries.get(flowId);
							if (held === undefined) {
								held = {
									hub: yield* PubSub.unbounded<ProgressEvent>(),
									count: 0,
								};
								entries.set(flowId, held);
							}
							held.count += 1;
							return held;
						}),
						(held) =>
							Effect.suspend(() => {
								held.count -= 1;
								if (held.count > 0) return Effect.void;
								entries.delete(flowId);
								return PubSub.shutdown(held.hub);
							}),
					);
					const subscription = yield* PubSub.subscribe(entry.hub);
					return Stream.fromSubscription(subscription).pipe(
						Stream.map(
							(event): FlowEvent => ({
								type: "progress",
								step: event.step,
								text: event.text,
							}),
						),
					);
				}),
			),
		flows: () => [...entries.keys()],
	};
};

export const follow = (
	store: Pick<Store, "subscribe" | "instance">,
	flowId: string,
	followers: Followers,
): Stream.Stream<FlowEvent, StoreError> =>
	Stream.suspend(() => {
		let found = false;
		return Stream.merge(
			store
				.subscribe(flowId, { from: 0 })
				.pipe(Stream.map((fact): FlowEvent => ({ type: "fact", fact }))),
			followers.follow(flowId),
		).pipe(
			Stream.takeUntilEffect((event) =>
				event.type !== "fact" || (!found && !ending(event.fact))
					? Effect.succeed(false)
					: Effect.map(store.instance(flowId), (row) => {
							found = row !== undefined && endedAs(row.state) !== undefined;
							return found && (row?.head ?? 0) <= event.fact.seq;
						}),
			),
		);
	});

type ShownWait = Pick<FlowWait, "name" | "kind" | "reason"> & {
	readonly seq: number;
};

export type FlowState =
	| {
			readonly state: Exclude<
				InstanceState,
				"failing" | "waiting" | "completed"
			>;
	  }
	| { readonly state: "failing"; readonly wait?: ShownWait }
	| { readonly state: "waiting"; readonly wait: ShownWait }
	| { readonly state: "completed"; readonly result?: unknown };

const shownWait = (waiting: Shown): ShownWait => {
	const { name, kind, reason } = waitOf(waiting);
	return {
		name,
		kind,
		...(reason === undefined ? {} : { reason }),
		seq: waiting.seq,
	};
};

export const flowStateOf = (facts: ReadonlyArray<Fact>): FlowState => {
	const life = lifecycleOf(visible(facts));
	switch (life.state) {
		case "ended": {
			const { result } = life.end.payload;
			return life.how === "completed" && result !== undefined
				? { state: life.how, result }
				: { state: life.how };
		}
		case "failing":
			return life.wait === undefined
				? { state: life.state }
				: { state: life.state, wait: shownWait(life.wait) };
		case "waiting":
			return { state: life.state, wait: shownWait(life.wait) };
		default:
			return { state: life.state };
	}
};
