import { describeFailure, type Refusal } from "@psytogen/flow";
import { Cause, Effect, type Scope } from "effect";
import { troubleOf } from "./trouble.js";

export type HealthCheck = () => Effect.Effect<string | undefined, Refusal>;

export const CHECKED_EVERY = 300_000;
const CHECKED_WITHIN = 60_000;

const found = new Set<string>();

export const moduleTroubles = (): readonly string[] => [...found];

const watched = (name: string, check: HealthCheck) => {
	const trouble = troubleOf(`health: ${name}`);
	const tell = (why: string | undefined) => {
		if (why === undefined) {
			found.delete(name);
			trouble.over();
			return;
		}
		found.add(name);
		trouble.found(why);
	};
	const look = Effect.suspend(check).pipe(
		Effect.timeout(CHECKED_WITHIN),
		Effect.catchCause((cause) => {
			const failure = Cause.squash(cause) as Partial<Refusal> | undefined;
			return Effect.succeed(
				`it could not be asked: ${failure?.reason ?? describeFailure(failure)}`,
			);
		}),
		Effect.map(tell),
	);
	return Effect.sleep(CHECKED_EVERY).pipe(
		Effect.andThen(look),
		Effect.forever,
		Effect.ensuring(
			Effect.sync(() => {
				found.delete(name);
				trouble.drop();
			}),
		),
	);
};

export const watchModules = (
	registrations: readonly {
		readonly health?: Readonly<Record<string, HealthCheck>>;
	}[],
): Effect.Effect<void, never, Scope.Scope> =>
	Effect.forEach(
		registrations.flatMap((each) => Object.entries(each.health ?? {})),
		([name, check]) => Effect.forkScoped(watched(name, check)),
		{ discard: true },
	);
