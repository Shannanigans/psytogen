import {
	Acting,
	type AnyTool,
	type Calling,
	type Calls,
	FlowContext,
	JournalStore,
	type Refusal,
	StaleWrite,
	type Store,
	type Unavailable,
	unavailable,
	userOf,
} from "@psytogen/flow";
import { Effect, Option } from "effect";

export type CodedRefusal = Refusal & { readonly code: string };

export interface Gate {
	readonly owes: (id: string) => Effect.Effect<boolean, never, JournalStore>;
	readonly refusal: CodedRefusal;
	readonly again: (entityId: string, id: string) => boolean;
}

export interface Ungated {
	readonly name: string;
	readonly description: string;
	readonly input: unknown;
}

const TRIES = 10;

let current: Gate | undefined;
let ungated: readonly Ungated[] = [];

export function useGate(
	registrations: readonly {
		readonly gate?: Gate;
		readonly ungated?: readonly Ungated[];
	}[],
): void {
	const gates = registrations.flatMap((each) => each.gate ?? []);
	if (gates.length > 1) {
		throw new Error(
			`${gates.length} modules' registrations name a gate, and one is asked; next: leave gate in one registration.ts`,
		);
	}
	current = gates[0];
	ungated = registrations.flatMap((each) => each.ungated ?? []);
}

const isOpen = (asked: Ungated): boolean =>
	ungated.some(
		(each) =>
			each.input === asked.input &&
			each.name === asked.name &&
			each.description === asked.description,
	);

const toldOf = (refusal: Refusal, gate: Gate): Refusal =>
	refusal.kind === undefined || refusal.kind === "forbidden"
		? gate.refusal
		: refusal.kind === "not found"
			? ({ ...refusal, code: gate.refusal.code } as CodedRefusal)
			: refusal;

export const throughGate = <O, E>(
	svc: Ungated,
	calling: Calls,
	store: Store,
	signIn: boolean,
	run: (calling: Calls) => Effect.Effect<O, E | Refusal>,
): Effect.Effect<O, E | Refusal> =>
	Effect.suspend(() => {
		const gate = current;
		if (gate === undefined) return run(calling);
		let person: string | undefined;
		const read: Effect.Effect<Calling> = Effect.map(
			Effect.isEffect(calling) ? calling : Effect.succeed(calling),
			(who) => {
				person = who.user?.id;
				return who;
			},
		);
		const again = (
			effect: Effect.Effect<O, E | Refusal>,
		): Effect.Effect<O, E | Refusal> =>
			Effect.retry(effect, {
				times: TRIES,
				while: (failure) =>
					failure instanceof StaleWrite &&
					failure.sent !== true &&
					person !== undefined &&
					gate.again(failure.entityId, person),
			});
		if (isOpen(svc)) return again(run(read));
		let stopped = false;
		const asked: Effect.Effect<Calling> = Effect.gen(function* () {
			const who = yield* read;
			if (who.user === undefined) return who;
			stopped = yield* gate
				.owes(who.user.id)
				.pipe(Effect.provideService(JournalStore, store));
			return stopped ? { ...who, user: undefined } : who;
		});
		const ran = (who: Calls) =>
			again(run(who)).pipe(
				Effect.mapError((failure) =>
					stopped && !(failure instanceof Error)
						? toldOf(failure as Refusal, gate)
						: failure,
				),
			);
		if (!signIn) return ran(asked);
		return Effect.flatMap(asked, (who) =>
			stopped ? Effect.fail(gate.refusal) : ran(who),
		);
	});

const isUnavailable = (answer: unknown): answer is Unavailable =>
	typeof answer === "object" &&
	answer !== null &&
	"_tag" in answer &&
	answer._tag === "Unavailable";

export const gatedTool = <T extends AnyTool>(tool: T): T => ({
	...tool,
	run: (input: Parameters<T["run"]>[0]) =>
		Effect.gen(function* () {
			const gate = current;
			const acting = yield* Acting;
			const context = Option.getOrUndefined(
				yield* Effect.serviceOption(FlowContext),
			);
			const person =
				acting === undefined
					? userOf(context?.by)
					: acting.acts === "sender"
						? userOf(acting.sender)
						: undefined;
			if (
				gate === undefined ||
				context === undefined ||
				person === undefined ||
				isOpen(tool) ||
				!(yield* gate
					.owes(person)
					.pipe(Effect.provideService(JournalStore, context.store)))
			) {
				return yield* tool.run(input);
			}
			const answer = yield* tool
				.run(input)
				.pipe(
					acting === undefined
						? Effect.provideService(FlowContext, { ...context, by: undefined })
						: Effect.provideService(Acting, { ...acting, sender: undefined }),
				);
			return isUnavailable(answer)
				? unavailable(
						`${answer.reason}; ${gate.refusal.reason}`,
						gate.refusal.next,
					)
				: answer;
		}),
});
