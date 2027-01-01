import { createHash } from "node:crypto";
import { Schema } from "effect";
import type { Sent } from "./ports/mail.ts";

const ONE_LINE = /^[^\p{Cc}\p{Zl}\p{Zp}]+$/u;

export const Subject = Schema.Trim.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(150),
	Schema.isPattern(ONE_LINE, { expected: "one line" }),
);

export const Text = Schema.String.check(
	Schema.isMaxLength(50_000),
	Schema.isPattern(/\S/, { expected: "a text" }),
);

/** An issue is known by this name alone: each address is mailed an issue of one name once. */
export const Name = Schema.String.check(
	Schema.isPattern(/^[a-z0-9][a-z0-9.-]{0,31}$/, {
		expected: "a short name, such as 1.2.3",
	}),
);

export const digestOf = (subject: string, text: string): string =>
	createHash("sha256").update(`${subject}\n${text}`).digest("hex");

/** `resting` goes on by itself; `stopped` once the command is run again. */
export const Stage = Schema.Literals(["sending", "resting", "stopped", "done"]);
export type Stage = typeof Stage.Type;

export const Trouble = Schema.Literals(["refused", "held", "unreachable"]);
export type Trouble = typeof Trouble.Type;

export const Counts = Schema.Struct({
	sent: Schema.Number,
	refused: Schema.Number,
	unknown: Schema.Number,
});
export type Counts = typeof Counts.Type;

/** An entry still to be mailed; `since` is its first try that may have been sent, for all anybody knows. */
export const Left = Schema.Struct({
	entry: Schema.String,
	since: Schema.NullOr(Schema.Number),
});
export type Left = typeof Left.Type;

/** `gone`: off the list by now. `expired`: it may have been sent, too long ago to ask again safely. */
export type Came = Sent | "gone" | "expired";

export type Tried = Left & {
	readonly at: number;
	readonly came: Came | "untried";
	/** An earlier try of this turn was cut short, and may have been sent. */
	readonly again: boolean;
};

/** Whether anybody was, or may have been, mailed: from then on an issue's subject and text stay as they are. */
export const mayHaveGone = (counts: Counts, left: readonly Left[]): boolean =>
	counts.sent + counts.unknown > 0 || left.some(({ since }) => since !== null);

/** As many troubles in a row are the sender's, not the addresses'. */
const OURS_IN_A_ROW = 3;

const isTrouble = (came: Tried["came"]): came is Trouble =>
	came === "refused" || came === "held" || came === "unreachable";

export function goesOn(tried: readonly Tried[]): boolean {
	const last = tried.slice(-OURS_IN_A_ROW);
	return (
		last.at(-1)?.came !== "held" &&
		!(
			last.length === OURS_IN_A_ROW && last.every(({ came }) => isTrouble(came))
		)
	);
}

/**
 * A refusal is the address's own only where the same round sent to another and
 * was not broken off: Resend answers 400 to a wrong key or sender too.
 */
export function judge(tried: readonly Tried[], before: Counts) {
	const count = (which: Tried["came"]) =>
		tried.filter(({ came }) => came === which).length;
	const met = tried.filter(({ came }) => came !== "untried");
	const ours = !goesOn(met) || count("sent") === 0;
	const drop = ours
		? []
		: tried.filter(({ came }) => came === "refused").map(({ entry }) => entry);
	const left = tried
		.filter(
			({ came }) =>
				came === "held" ||
				came === "unreachable" ||
				came === "untried" ||
				(ours && came === "refused"),
		)
		.map(
			({ entry, since, at, came, again }): Left => ({
				entry,
				since: came === "unreachable" || again ? (since ?? at) : since,
			}),
		);
	return {
		drop,
		left,
		trouble: tried.findLast(({ came }) => isTrouble(came))?.came as
			| Trouble
			| undefined,
		counts: {
			sent: before.sent + count("sent"),
			refused: before.refused + drop.length,
			unknown: before.unknown + count("expired"),
		},
	};
}
