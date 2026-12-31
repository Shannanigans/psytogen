import { Effect } from "effect";
import { UserTable } from "../src/modules/Auth/repository.ts";
import { ROLES } from "../src/providers/procedures/roles.ts";

export const memoryUsers =
	(users: Readonly<Record<string, string | null>>) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.provideService(effect, UserTable, (id) =>
			Effect.succeed(
				Object.hasOwn(users, id) ? { id, role: users[id] ?? null } : undefined,
			),
		);

export const admittedRole = (
	admits: (role: string | null) => boolean,
): string | null => [null, ...ROLES].find(admits) ?? null;

export const libraryAnswer = <S>(
	response: S,
	headers: Headers = new Headers(),
): { headers: Headers; response: S } => ({ headers, response });

export const librarySession = (id: string, role: string | null) => {
	const at = new Date(0);
	return {
		user: {
			id,
			name: id,
			email: `${id}@example.com`,
			emailVerified: false,
			image: null,
			createdAt: at,
			updatedAt: at,
			role,
			lastActive: new Date(),
		},
		session: {
			id: `s-${id}`,
			createdAt: at,
			updatedAt: at,
			userId: id,
			expiresAt: at,
			token: `fake-session-token-${id}`,
			ipAddress: null,
			userAgent: null,
		},
	};
};
