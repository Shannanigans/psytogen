import { Effect, Schema } from "effect";
import { DELIVERY_VERSION, EVERY, HOLD_AFTER } from "./constants.js";
import { type Calling, FlowContext, Sends } from "./door.js";
import { erasureOf } from "./erased.js";
import {
	continueAs,
	type Flow,
	flow,
	nextMessage,
	senderOf,
	step,
	type Waits,
} from "./flow.js";
import {
	inboxOf,
	outsideOf,
	type PartyId,
	partyIn,
	type Recipient,
	segmentOf,
} from "./id.js";
import type { InstanceRead } from "./instances.js";
import { stepAt, takes } from "./lifecycle.js";
import { migration } from "./migration.js";
import { KEY_SEPARATOR, keyed, nameIn } from "./separators.js";
import {
	type Fact,
	firstOf,
	type NewFact,
	type Store,
	type StoreError,
	visible,
} from "./store.js";

export interface Delivery {
	readonly party: Recipient;
	readonly destination: string;
	readonly name: string;
	readonly payload: unknown;
	readonly from: PartyId | undefined;
	readonly key: string;
}

export type DeliveryState =
	| "waiting"
	| "sending"
	| "held"
	| "set aside"
	| "passed over"
	| "delivered";

const DELIVERIES_A_SEGMENT = 50;

const DELIVER = "deliver";

const deliverStep = (seq: number): string => keyed(DELIVER, seq);

const PASSED = "nothing sent: ";

export const passedOver = ({ step, result }: NewFact): string | undefined =>
	nameIn(String(step)) === DELIVER &&
	typeof result === "string" &&
	result.startsWith(`${PASSED}erased `)
		? result.slice(PASSED.length)
		: undefined;

const fromSpaced = migration<null>({
	transform: ({ passed, open }) => ({
		input: null,
		open,
		passed: passed.map((each) => ({
			...each,
			payload:
				typeof each.payload.step === "string"
					? {
							...each.payload,
							step: each.payload.step.replace(
								/^deliver (?=\d+$)/,
								`${DELIVER}${KEY_SEPARATOR}`,
							),
						}
					: each.payload,
		})),
	}),
});

const EVERY_WAIT = { name: EVERY, or: [], from: undefined } as const;

const delivered = (
	seq: number,
	deliver: (delivery: Delivery) => Effect.Effect<unknown, unknown, Sends>,
) =>
	Effect.gen(function* () {
		const { id, store } = yield* FlowContext;
		const party = segmentOf(id).first as Recipient;
		const outside = outsideOf(party);
		const [fact] = yield* store.load(inboxOf(id), {
			after: seq - 1,
			upTo: seq,
		});
		if (fact === undefined || outside === undefined || "problem" in outside) {
			return yield* Effect.die(
				new Error(`deliver: ${party} holds no message at ${seq}`),
			);
		}
		const erased = erasureOf(fact);
		if (erased !== undefined) {
			return { result: `${PASSED}${erased.words}` };
		}
		const answer = yield* Effect.provideService(
			deliver({
				party,
				destination: outside.destination,
				name: String(fact.payload.name),
				payload: fact.payload.payload,
				from: partyIn(fact.payload.from),
				key: `${party}@${seq}`,
			}),
			Sends,
			Effect.void,
		);
		return { result: answer === undefined ? null : answer };
	});

export const deliveryFlow = <W extends Waits>(
	name: string,
	deliver: (delivery: Delivery) => Effect.Effect<unknown, unknown, Sends>,
	options: { readonly waits: W },
): Flow<null, string, unknown, W> => {
	if (name === "" || name.includes("/")) {
		throw new Error(
			`deliveryFlow ${JSON.stringify(name)}: a delivery's name is the <Module>.<gateway> of its parties, outside:<name>/<destination>, so it is not empty and holds no /; next: name it as the gateway it calls`,
		);
	}
	return flow(
		name,
		(input) =>
			Effect.gen(function* () {
				for (let taken = 0; taken < DELIVERIES_A_SEGMENT; taken += 1) {
					const seq = yield* nextMessage();
					yield* step(DELIVER, delivered(seq, deliver), {
						key: seq,
						attempts: HOLD_AFTER,
					});
				}
				return yield* step("close", continueAs(input));
			}),
		{
			version: DELIVERY_VERSION,
			input: Schema.Null,
			waits: options.waits,
			migrations: { "1": fromSpaced },
		},
	);
};

export interface Outbox {
	readonly instance: InstanceRead | undefined;
	readonly next:
		| {
				readonly seq: number;
				readonly state: Extract<DeliveryState, "waiting" | "sending" | "held">;
		  }
		| undefined;
}

export const deliveryAt = (
	store: Pick<Store, "current" | "rows" | "load">,
	party: string,
) =>
	Effect.gen(function* () {
		const open = yield* store.current(party);
		const [instance] = open === undefined ? [] : yield* store.rows([open]);
		const taken = instance?.bounds.get(EVERY) ?? 0;
		if (instance === undefined || taken === 0) {
			return { instance, taken, at: false };
		}
		const { id, life } = instance;
		const step = stepAt(life);
		if (step !== undefined || life.wait !== undefined) {
			return { instance, taken, at: step === deliverStep(taken) };
		}
		const last = visible(yield* store.load(id)).findLast(
			({ kind }) => kind === "wait_ended" || kind === "step_completed",
		);
		return { instance, taken, at: last?.kind === "wait_ended" };
	});

export const outboxOf = (
	store: Pick<Store, "current" | "rows" | "load" | "named">,
	party: string,
	caller?: Calling,
): Effect.Effect<Outbox, StoreError> =>
	Effect.gen(function* () {
		const outside = outsideOf(party);
		if (outside === undefined || "problem" in outside) {
			return yield* Effect.die(
				new Error(
					`outboxOf: ${JSON.stringify(party)} is no outside party; next: name one outside:<Module>.<gateway>/<destination>`,
				),
			);
		}
		const from = caller === undefined ? undefined : senderOf(caller);
		const sent = (fact: Fact | undefined) => fact?.payload.from === from;
		const { instance, taken, at } = yield* deliveryAt(store, party);
		if (instance === undefined) return { instance, next: undefined };
		if (
			at &&
			(caller === undefined ||
				sent((yield* store.named(inboxOf(party), [[EVERY, taken - 1]], 1))[0]))
		) {
			return {
				instance,
				next: {
					seq: taken,
					state: instance.life.state === "held" ? "held" : "sending",
				},
			};
		}
		const waiting = yield* firstOf(
			store,
			inboxOf(party),
			[[EVERY, taken]],
			(fact) =>
				takes(EVERY_WAIT, instance.bounds, fact) &&
				(caller === undefined || sent(fact)),
		);
		return {
			instance,
			next:
				waiting === undefined
					? undefined
					: { seq: waiting.seq, state: "waiting" },
		};
	});
