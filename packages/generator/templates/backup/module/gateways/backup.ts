import { bind, gateway } from "@psytogen/flow";
import { Effect, Option } from "effect";
import { BACKUP } from "../../../providers/env/env.ts";
import { store } from "../adapters/backup/store/index.ts";
import { backupFailed, backupPort, type Copy } from "../ports/backup.ts";
import { AGAIN, daysAfter, dueOf, lateOf, WITHIN } from "../schedule.ts";

// psytogen:imports

const bound = bind(
	backupPort,
	{
		store,
		// psytogen:adapters
	},
	BACKUP,
);

const OPENED_AT_ONCE = 8;

export const requireBackup = () => Effect.runPromise(bound.ready());

export const takeCopy = gateway(bound.take, {
	sends: false,
	reaches: "the backup port's adapters",
});

export const listCopies = gateway(
	(after?: string) =>
		Effect.gen(function* () {
			const { copies, ...page } = yield* bound.list(after);
			const listed = yield* Effect.forEach(
				copies,
				(copy) =>
					Effect.map(bound.opens(copy.id), (opens) => ({ ...copy, opens })),
				{ concurrency: OPENED_AT_ONCE },
			);
			return { copies: listed, ...page };
		}),
	{ sends: false, reaches: "the backup port's adapters" },
);

const everyCopy = Effect.gen(function* () {
	const copies: Copy[] = [];
	let after: string | undefined;
	do {
		const page: { copies: readonly Copy[]; next?: string } =
			yield* bound.list(after);
		copies.push(...page.copies);
		after = page.next;
	} while (after !== undefined);
	return copies;
});

export const copyAt = gateway(
	(id: string) =>
		Effect.map(everyCopy, (copies) => copies.find((copy) => copy.id === id)),
	{ sends: false, reaches: "the backup port's adapters" },
);

export const copiesLate = gateway(
	() => Effect.map(everyCopy, (copies) => lateOf(copies, new Date())),
	{ sends: false, reaches: "the backup port's adapters" },
);

export const restoreCopy = gateway(bound.restore, {
	sends: false,
	reaches: "the backup port's adapters",
});

export const keepSchedule = gateway(
	() =>
		Effect.gen(function* () {
			const now = new Date();
			const removed = yield* bound.removePast(now).pipe(
				Effect.as(true),
				Effect.catch(() => Effect.succeed(false)),
			);
			const copies = yield* everyCopy;
			// psytogen:past
			const due = dueOf(copies, now);
			if ("keep" in due) {
				const taken = yield* bound
					.take(daysAfter(due.keep, now))
					.pipe(Effect.timeoutOption(WITHIN));
				if (Option.isNone(taken)) {
					return yield* backupFailed(
						"no copy of the database was taken",
						`it was not done in ${WITHIN}; take one by pnpm command backup.take, which has no limit`,
					);
				}
				copies.push(taken.value);
			}
			const next = dueOf(copies, now);
			return removed && "rest" in next ? next.rest : AGAIN;
		}).pipe(Effect.catch(() => Effect.succeed(AGAIN))),
	{ sends: false, reaches: "the backup port's adapters" },
);
