import {
	describeUnquoted,
	JournalStore,
	rebuildReadModel,
} from "@psytogen/flow";
import type { Rebuild } from "@psytogen/runtime";
import { Cause, Effect } from "effect";

export interface Stopped {
	readonly stopped: string;
	readonly next: string;
}

const stoppedBy = (failure: string): Stopped => {
	const [stopped = failure, next] = failure.split("; next: ");
	return {
		stopped,
		next:
			next === undefined
				? "run it again once that is fixed"
				: `${next}, then run it again`,
	};
};

export const rebuildIn = (
	rebuilds: Readonly<Record<string, Rebuild>>,
	name: string,
) =>
	Effect.gen(function* () {
		const model = Object.hasOwn(rebuilds, name) ? rebuilds[name] : undefined;
		if (model === undefined) return undefined;
		return yield* rebuildReadModel(yield* JournalStore, model).pipe(
			Effect.catchCause((cause) =>
				Effect.succeed(stoppedBy(describeUnquoted(Cause.squash(cause)))),
			),
		);
	});
