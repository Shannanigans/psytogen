import { adapter } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import {
	MAIL_FROM,
	RESEND_API_KEY,
	readConfig,
} from "../../../../../providers/env/env.ts";
import { type Mail, mailPort, type Sent } from "../../../ports/mail.ts";

const EMAILS = "https://api.resend.com/emails";

const TIMEOUT = 10_000;

/** Resend takes 10 requests a second from one team, every key and server of it together. */
export const REQUESTS_A_SECOND = 5;

/** Answers that say this message will never be taken. */
const REFUSED = [400, 422];

/** The key, the sender or the limit: no message is taken, and this one was not. */
const HELD = [401, 403, 429];

let free = 0;

const turn = Effect.suspend(() => {
	const now = Date.now();
	const at = Math.max(now, free);
	free = at + 1000 / REQUESTS_A_SECOND;
	return Effect.sleep(at - now);
});

function sentBy(status: number | undefined): Sent {
	if (status === undefined) return "unreachable";
	if (REFUSED.includes(status)) return "refused";
	return HELD.includes(status) ? "held" : "unreachable";
}

export const resend = adapter(mailPort, "resend", (): Mail => {
	const key = readConfig(RESEND_API_KEY);
	const from = readConfig(MAIL_FROM);
	return {
		send: (message) =>
			Effect.andThen(
				turn,
				Effect.promise(async (): Promise<Sent> => {
					const response = await fetch(EMAILS, {
						method: "POST",
						redirect: "error",
						signal: AbortSignal.timeout(TIMEOUT),
						headers: {
							authorization: `Bearer ${Redacted.value(key)}`,
							"content-type": "application/json",
							"idempotency-key": message.key,
						},
						body: JSON.stringify({
							from,
							to: message.to,
							subject: message.subject,
							text: message.text,
							headers: message.headers,
						}),
					}).catch(() => undefined);
					await response?.body?.cancel();
					if (response?.ok) return "sent";
					// Resend's own words may quote the address: its status alone is told.
					console.error(
						`mail: not sent, Resend ${response === undefined ? "was not reached" : `answered ${response.status}`}`,
					);
					return sentBy(response?.status);
				}),
			),
	};
});
