import { describeFailure, JournalStore, runService } from "@psytogen/flow";
import { tellLog } from "@psytogen/runtime";
import { Effect } from "effect";
import { flowStore } from "../../providers/offers/offers.ts";
import type { Message } from "./ports/mail.ts";
import { holdsPassword } from "./repository.ts";
import { sendMail } from "./services/sendMail.ts";

export const LINK_LASTS = 3600;

export const MOST_AN_HOUR = 5;

/** The most sent whoever asks: above `MOST_AN_HOUR`, so one network leaves the owner's own. */
export const MOST_FROM_ALL = 20;

export const KEPT_FOR_RESETS = 5;

const HOUR = 3_600_000;
const MOST_ADDRESSES = 10_000;

type Asked = { readonly at: number; readonly from: string };

function hourly(most: number) {
	const done = new Map<string, Asked[]>();
	const lately = (to: string) =>
		(done.get(to) ?? []).filter(({ at }) => Date.now() - at < HOUR);
	return {
		mayBe: (to: string, from: string): boolean => {
			const all = lately(to);
			return (
				all.length < most &&
				all.filter((each) => each.from === from).length < MOST_AN_HOUR
			);
		},
		count: (to: string, from: string): void => {
			const all = [...lately(to), { at: Date.now(), from }];
			done.delete(to);
			const [earliest] = done.keys();
			if (done.size >= MOST_ADDRESSES && earliest !== undefined)
				done.delete(earliest);
			done.set(to, all);
		},
	};
}

const sent = hourly(MOST_FROM_ALL - KEPT_FOR_RESETS);
const resets = hourly(KEPT_FOR_RESETS);
const replaced = hourly(MOST_FROM_ALL - KEPT_FOR_RESETS);

export const mayReplace = (to: string, from: string): boolean =>
	sent.mayBe(to, from) && replaced.mayBe(to, from);

export const countReplaced = replaced.count;

export const BY_ITSELF = {
	source: "step",
	user: undefined,
	address: undefined,
} as const;

/** Counted apart from a sign-up's emails, or a stranger's sign-ups would keep an owner from a link. */
export function postReset(id: string, message: Message, from: string): void {
	Effect.runPromise(
		holdsPassword(id).pipe(Effect.provideService(JournalStore, flowStore())),
	).then(
		(held) => {
			if (held) post(message, from, resets);
		},
		(error) => tellLog(`an email was not sent: ${describeFailure(error)}`),
	);
}

/** Not waited for: how long an answer takes would tell whether an email was sent. `from` is the network that asked. */
export function post(message: Message, from: string, counted = sent): void {
	if (!counted.mayBe(message.to, from)) {
		tellLog(
			`an address is sent ${MOST_AN_HOUR} emails an hour at one network's asking and ${MOST_FROM_ALL} at everybody's, ${KEPT_FOR_RESETS} of them resets alone (MOST_AN_HOUR, MOST_FROM_ALL and KEPT_FOR_RESETS in backend/src/modules/Auth/letters.ts), and one was asked for past it`,
		);
		return;
	}
	counted.count(message.to, from);
	Effect.runPromise(
		Effect.suspend(() =>
			runService(sendMail, message, BY_ITSELF, flowStore()),
		).pipe(Effect.catch(() => Effect.void)),
	).catch((error) =>
		tellLog(`an email was not sent: ${describeFailure(error)}`),
	);
}

/** The name whoever signed up gave is left out: they may be a stranger writing to this address. */
export const proveLetter = (
	to: string,
	site: string,
	link: string,
): Message => ({
	to,
	subject: "Confirm your email address",
	text: `Someone, we hope you, signed up at ${site} with this email address. If it was you, open this link within the hour and enter the password you chose:\n\n${link}\n\nIf it was not you, there is nothing to do: nobody signs in with this address until it is confirmed. You can still sign up with it yourself, which takes the place of this.`,
});

export const knownLetter = (to: string, site: string): Message => ({
	to,
	subject: "You already have an account",
	text: `Someone, perhaps you, tried to sign up at ${site} with this email address, which already has an account. Nothing was changed.\n\nIf it was you, sign in with the password you chose, or ask for a new one on the sign-in page. If you have not confirmed this address yet, ask for another link on the sign-in page.\n\nIf it was not you, there is nothing to do.`,
});

export const resetLetter = (
	to: string,
	site: string,
	link: string,
): Message => ({
	to,
	subject: "Choose a new password",
	text: `Someone, we hope you, asked for a new password at ${site} for the account with this email address. If it was you, open this link within the hour and choose one. It works once:\n\n${link}\n\nChoosing one signs the account out everywhere and ends its keys.\n\nIf it was not you, there is nothing to do: the password is as it was. Give this link to nobody.`,
});

export const signUpAgainLetter = (to: string, site: string): Message => ({
	to,
	subject: "Sign up again",
	text: `Someone, perhaps you, asked for a new password at ${site} for this email address. It was never confirmed, so there is no password to replace.\n\nIf it was you, sign up again with this address and the password you want, which takes the place of the sign-up before it.\n\nIf it was not you, there is nothing to do.`,
});
