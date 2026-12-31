import {
	type AnyFlow,
	type FlowEnded,
	type KeyReused,
	type NoSuchFlow,
	type NoSuchWait,
	type NotAdmitted,
	type PayloadRefused,
	type Refusal,
	type Rule,
	refuse,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";

export const bytesOf = (value: unknown): number | undefined => {
	let json: string | undefined;
	try {
		json = JSON.stringify(value);
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		return undefined;
	}
	return json === undefined ? 0 : new TextEncoder().encode(json).length;
};

const keyProblem = (key: string): string | undefined =>
	key === "" ? "is empty" : undefined;

export const SignalInput = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	payload: Schema.Unknown,
	key: Schema.optional(Schema.String.check(Schema.makeFilter(keyProblem))),
});

type Admits = Rule<{ readonly starter: string | undefined }>;

export type Signal = (typeof SignalInput)["Type"] & { readonly flow: string };

export type Holder = { readonly id: string; readonly definition: AnyFlow };

export interface SignalJournal<R> {
	readonly maxBytes: number | undefined;
	readonly holding: (
		flow: string,
		id: string,
	) => Effect.Effect<Holder, never, R>;
	readonly send: (
		definition: AnyFlow,
		id: string,
		name: string,
		payload: unknown,
		options: { readonly key?: string; readonly admits?: Admits },
	) => Effect.Effect<
		unknown,
		| NoSuchWait
		| PayloadRefused
		| NotAdmitted
		| NoSuchFlow
		| KeyReused
		| FlowEnded,
		R
	>;
}

let own: { readonly maxBytes: number | undefined } | undefined;

export function useSignalBytes(
	bound: { readonly maxBytes: number | undefined } | undefined,
): void {
	own = bound;
}

export const ENDED_REFUSED = {
	reason: (id: string, end: string) =>
		`${id} has ${end}: no wait of it will take a signal`,
	next: "signal a flow that has not ended",
};

const boundOf = (given: number | undefined): number | undefined => {
	const { maxBytes } = own ?? { maxBytes: given };
	if (
		maxBytes !== undefined &&
		!(Number.isSafeInteger(maxBytes) && maxBytes >= 0)
	) {
		throw new Error(
			`the most a signal may weigh is ${maxBytes}, no whole number of bytes of at least 0; next: set MAX_SIGNAL_BYTES to one, or NONE: as generated, in backend/src/modules/Journal/limits.ts`,
		);
	}
	return maxBytes;
};

export const weightProblem = (
	payload: unknown,
	maxBytes: number | undefined,
	key?: string,
): { readonly reason: string; readonly next: string } | undefined => {
	const most = boundOf(maxBytes);
	const bytes = bytesOf(payload);
	if (bytes === undefined) {
		return {
			reason: "a signal's payload nests too deeply to be weighed as JSON",
			next: "send a payload nested less deeply",
		};
	}
	const weight = bytes + (bytesOf(key) ?? 0);
	return most !== undefined && weight > most
		? {
				reason: `a signal's payload and key weigh ${weight} bytes as JSON together, and the most is ${most}`,
				next: "keep what is larger in a record and send its id",
			}
		: undefined;
};

const sendTo = <R>(
	journal: SignalJournal<R>,
	definition: AnyFlow,
	id: string,
	input: Omit<Signal, "flow" | "id">,
	admits: Admits | undefined,
) => {
	const { name, payload, key } = input;
	return journal
		.send(definition, id, name, payload, {
			...(key === undefined ? {} : { key }),
			...(admits === undefined ? {} : { admits }),
		})
		.pipe(
			Effect.as<{ readonly id: string } | { readonly ended: string }>({
				id,
			}),
			Effect.catchTag("NoSuchWait", (missing) =>
				refuse(missing.reason, missing.next, "invalid"),
			),
			Effect.catchTag("NotAdmitted", (refused) =>
				refuse(refused.reason, refused.next, refused.kind),
			),
			Effect.catchTag("PayloadRefused", (refused) =>
				refuse(
					`${definition.name}'s wait "${name}" does not read the payload: ${refused.issues}`,
					"send a payload the wait's schema reads",
					"invalid",
				),
			),
			Effect.catchTag("NoSuchFlow", () =>
				refuse(`no flow ${id}`, "signal a flow that was started", "not found"),
			),
			Effect.catchTag("KeyReused", (reused) =>
				refuse(
					`the key "${reused.key}" names another signal on ${id}`,
					"give each signal a key of its own",
					"invalid",
				),
			),
			Effect.catchTag("FlowEnded", (ended) =>
				Effect.succeed({ ended: ended.end }),
			),
		);
};

export const admitSignal = <R>(
	{ flow, id, ...input }: Signal,
	journal: SignalJournal<R>,
	own: { readonly admits?: Admits } = {},
): Effect.Effect<{ readonly id: string }, Refusal, R> =>
	Effect.gen(function* () {
		const heavy = weightProblem(input.payload, journal.maxBytes, input.key);
		const problem = input.key === undefined ? undefined : keyProblem(input.key);
		if (problem !== undefined) {
			return yield* refuse(
				`a signal's key ${problem}`,
				"send the signal with a key of one character or more, or with none",
				"invalid",
			);
		}
		if (heavy !== undefined) {
			return yield* refuse(heavy.reason, heavy.next, "invalid");
		}
		const first = yield* journal.holding(flow, id);
		const sent = yield* sendTo(
			journal,
			first.definition,
			first.id,
			input,
			own.admits,
		);
		if (!("ended" in sent)) return sent;
		const next = yield* journal.holding(flow, id);
		if (next.id === first.id) {
			return yield* refuse(
				ENDED_REFUSED.reason(first.id, sent.ended),
				ENDED_REFUSED.next,
				"conflict",
			);
		}
		const resent = yield* sendTo(
			journal,
			next.definition,
			next.id,
			input,
			own.admits,
		);
		if (!("ended" in resent)) return resent;
		return yield* refuse(
			ENDED_REFUSED.reason(next.id, resent.ended),
			ENDED_REFUSED.next,
			"conflict",
		);
	});
