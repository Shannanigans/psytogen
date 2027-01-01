import type { Counts, Stage, Trouble } from "./issue.ts";

const WHY: Readonly<Record<Trouble, string>> = {
	refused: "Resend refuses the mails themselves",
	held: "Resend takes no mail now: its limit is reached, or its key or sender is not accepted",
	unreachable: "Resend does not answer, or fails",
};

const AGAIN = "run the same command again";

/** What the operator is told once there is nothing to wait for, and the exit code; nothing while the sending moves. */
export function told(
	now: Counts & {
		readonly stage: Stage;
		readonly trouble: Trouble | null;
		readonly held: boolean;
		readonly unsent: number;
	},
	still: boolean,
): { readonly says: string; readonly code: number } | undefined {
	const counts = [
		`${now.sent} sent`,
		`${now.refused} refused by Resend and deleted from the list`,
		`${now.unknown} not known to have arrived, and not tried again`,
		`${now.unsent} not sent`,
	].join(", ");
	const why =
		now.trouble === null
			? ""
			: ` ${WHY[now.trouble]}; the server's log says more.`;
	if (now.stage === "done") {
		const failed = now.refused + now.unknown + now.unsent > 0;
		return { says: `done: ${counts}.${why}`, code: failed ? 1 : 0 };
	}
	if (now.held) {
		return {
			says: `held: ${counts}. The sending failed five times, and the server's log says why; once it is mended, ${AGAIN}.`,
			code: 1,
		};
	}
	if (now.stage === "stopped") {
		return {
			says: `stopped: ${counts}.${why} Within 7 days, ${AGAIN} and it goes on where it stopped.`,
			code: 1,
		};
	}
	if (now.stage === "resting") {
		return {
			says: `not done: ${counts}.${why} It tries again by itself; to see how far it is, ${AGAIN}.`,
			code: 75,
		};
	}
	return still
		? {
				says: `not done: ${counts}, as last counted, which is after every 25. Nothing moved for two minutes: is the server running? It goes on by itself once it is; to see how far, ${AGAIN}.`,
				code: 75,
			}
		: undefined;
}
