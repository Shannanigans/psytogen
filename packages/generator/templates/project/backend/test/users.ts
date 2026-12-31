import type { Effect } from "effect";

export const memoryUsers =
	(_users: Readonly<Record<string, string | null>>) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		effect;

export const admittedRole = (
	_admits: (role: string | null) => boolean,
): string | null => null;
