import { Duration } from "effect";
import type { Copy } from "./ports/backup.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A person erased is in no copy once the longest of these has passed. */
export const SCHEDULE = [
	{ everyDays: 7, keptDays: 27 },
	{ everyDays: 1, keptDays: 6 },
] as const;

export const AGAIN = HOUR;

export const WITHIN = "6 hours";
export const ROUND_WITHIN = "7 hours";

export const KEPT_DAYS = Math.max(...SCHEDULE.map(({ keptDays }) => keptDays));

export const daysAfter = (days: number, now: Date): Date =>
	new Date(now.getTime() + days * DAY);

export const isPastKept = ({ takenAt }: Copy, now: Date): boolean =>
	Date.parse(takenAt) < daysAfter(-KEPT_DAYS - 1, now).getTime();

const begunBy = (copies: readonly Copy[], now: Date) =>
	copies.filter(({ takenAt }) => Date.parse(takenAt) <= now.getTime() + HOUR);

export function dueOf(
	copies: readonly Copy[],
	now: Date,
): { readonly keep: number } | { readonly rest: number } {
	const rests = SCHEDULE.map(({ everyDays, keptDays }) => {
		const last = begunBy(copies, now)
			.filter(
				({ takenAt, until }) =>
					Date.parse(until) - Date.parse(takenAt) >= keptDays * DAY - HOUR,
			)
			.map(({ takenAt }) => Date.parse(takenAt));
		const rest = Math.max(0, ...last) + everyDays * DAY - now.getTime();
		return { keptDays, rest };
	});
	const due = rests.find(({ rest }) => rest <= 0);
	return due === undefined
		? { rest: Math.min(...rests.map(({ rest }) => rest)) }
		: { keep: due.keptDays };
}

const OFTEN = Math.min(...SCHEDULE.map(({ everyDays }) => everyDays)) * DAY;

export function lateOf(copies: readonly Copy[], now: Date): string | undefined {
	const begun = begunBy(copies, now);
	const newest = Math.max(...begun.map(({ takenAt }) => Date.parse(takenAt)));
	const allowed = OFTEN + Duration.toMillis(WITHIN);
	if (now.getTime() - newest <= allowed) return undefined;
	const why =
		begun.length === 0
			? "there is no copy of the database"
			: `the newest copy of the database was taken at ${new Date(newest).toISOString()}, and one is due every ${OFTEN / HOUR} hours`;
	return `${why}; next: read the log's lines that begin backup:, and deploy less often than a copy takes, since each deploy cuts the one under way`;
}
