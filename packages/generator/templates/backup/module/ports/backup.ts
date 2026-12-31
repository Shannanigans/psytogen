import { port, type Refusal } from "@psytogen/flow";
import { refuseAndTell } from "@psytogen/runtime";
import { Effect, type Redacted } from "effect";

export type Copy = {
	readonly id: string;
	readonly takenAt: string;
	readonly until: string;
	readonly bytes: number;
};

/** `why` goes to the server's log: it quotes nothing a copy holds. */
export const backupFailed = (what: string, why: string) =>
	refuseAndTell(
		`backup: ${what}: ${why}`,
		`${what}: ${why}`,
		"mend what it names, then try again",
		"unavailable",
	);

/** `inPlace`: over the project's own, where whoever was erased since is there until `ON_RESTORED` has run. `takenAt`: when the copy began, or before. */
export type Restored = { readonly takenAt: string } & (
	| { readonly beside: Redacted.Redacted<string> }
	| { readonly inPlace: true }
);

export interface Backup {
	readonly ready: () => Effect.Effect<void>;
	readonly take: (until: Date) => Effect.Effect<Copy, Refusal>;
	readonly list: (
		after?: string,
	) => Effect.Effect<
		{ readonly copies: readonly Copy[]; readonly next?: string },
		Refusal
	>;
	readonly opens: (id: string) => Effect.Effect<boolean, Refusal>;
	readonly restore: (id: string) => Effect.Effect<Restored, Refusal>;
	readonly removePast: (now: Date) => Effect.Effect<number, Refusal>;
}

const HOUR = 3_600_000;

const contract = (adapter: Backup) =>
	Effect.gen(function* () {
		yield* adapter.ready();
		const holds = (what: string, held: boolean) =>
			held ? Effect.void : Effect.die(new Error(`the backup port: ${what}`));
		const listed = Effect.gen(function* () {
			const held: string[] = [];
			let after: string | undefined;
			do {
				const page: { copies: readonly Copy[]; next?: string } =
					yield* adapter.list(after);
				held.push(...page.copies.map(({ id }) => id));
				after = page.next;
			} while (after !== undefined);
			return held;
		});
		const kept = yield* adapter.take(new Date(Date.now() + HOUR));
		const past = yield* adapter.take(new Date(0));
		const before = yield* listed;
		yield* holds(
			"a copy taken is listed",
			before.includes(kept.id) && before.includes(past.id),
		);
		yield* holds("a copy taken opens", yield* adapter.opens(kept.id));
		yield* adapter.removePast(new Date(HOUR));
		const after = yield* listed;
		yield* holds("a copy past its time is gone", !after.includes(past.id));
		yield* holds("a copy in its time stays", after.includes(kept.id));
		yield* adapter.restore(kept.id);
	});

export const backupPort = port("backup", contract);
