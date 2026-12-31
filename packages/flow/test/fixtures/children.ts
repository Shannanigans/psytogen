import { Cause, Effect, Exit } from "effect";
import { unitOfWork, Writes } from "../../src/door.js";
import { type Flow, type Recorded, started, startOf } from "../../src/flow.js";
import type { Staged, StaleWrite, Store, StoreError } from "../../src/store.js";

export const startedUnder = <I>(
	store: Store,
	definition: Pick<Flow<I, unknown, unknown>, "name" | "version" | "input">,
	id: string,
	input: I,
	parent: string,
): Effect.Effect<unknown, StaleWrite | StoreError> =>
	startOf(`child ${id}`, id, {
		flow: definition.name,
		input,
		takes: definition.input,
		version: definition.version,
		parent,
	}).pipe(
		Effect.orDie,
		Effect.flatMap((fact) =>
			store.append([{ entityId: id, facts: [fact], after: 0 }]),
		),
	);

export const startWrite = <I, A, E>(
	definition: Flow<I, A, E>,
	id: string,
	input: I,
): Recorded => {
	const staged: Array<Recorded | Staged> = [];
	const exit = Effect.runSyncExit(
		started(definition, id, input).pipe(
			Effect.provideService(Writes, unitOfWork(`started ${id}`, staged).writes),
		),
	);
	if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);
	const [write] = staged;
	if (write === undefined || "statement" in write) {
		throw new Error(`started ${id} staged no write`);
	}
	return write;
};
