import {
	type JournalStore,
	type Refusal,
	repository,
	type Writes,
} from "@psytogen/flow";
import { landNow } from "@psytogen/runtime";
import { Cause, Effect } from "effect";

/** What failed, by the names and codes down its causes: a message may quote an id, a person's text or a secret. */
const failureOf = (error: unknown): string => {
	const names: string[] = [];
	for (
		let at = error;
		at instanceof Object && names.length < 8;
		at = "cause" in at ? at.cause : undefined
	) {
		const { _tag, name, code } = at as Readonly<Record<string, unknown>>;
		names.push(
			[_tag ?? name, code].filter((each) => typeof each === "string").join(" "),
		);
	}
	return names.filter((each) => each !== "").join(": ") || "no error";
};

const tell = (what: string, why: string): void => {
	process.stderr.write(
		`Erasure.walk: ${what} of one person was not erased, tried again tomorrow: ${why}\n`,
	);
};

export const apart = repository(
	(
		what: string,
		erasing: Effect.Effect<unknown, never, JournalStore | Writes>,
	): Effect.Effect<void, Refusal, JournalStore | Writes> =>
		landNow(erasing).pipe(
			Effect.flatMap((took) =>
				typeof took === "string"
					? Effect.sync(() => tell(what, "what holds it did not let it"))
					: Effect.void,
			),
			Effect.catchCause((cause) =>
				Cause.hasInterrupts(cause)
					? Effect.failCause(cause)
					: Effect.sync(() => tell(what, failureOf(Cause.squash(cause)))),
			),
		),
);
