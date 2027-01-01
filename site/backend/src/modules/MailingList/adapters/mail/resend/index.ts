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

/** Answers that say this message will never be taken; any other failure may pass. */
const FINAL = [400, 422];

export const resend = adapter(mailPort, "resend", (): Mail => {
	const key = readConfig(RESEND_API_KEY);
	const from = readConfig(MAIL_FROM);
	return {
		send: (message) =>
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
					}),
				}).catch(() => undefined);
				await response?.body?.cancel();
				if (response?.ok) return "sent";
				// Resend's own words may quote the address: its status alone is told.
				console.error(
					`mail: not sent, Resend ${response === undefined ? "was not reached" : `answered ${response.status}`}`,
				);
				return FINAL.includes(response?.status ?? 0)
					? "refused"
					: "unreachable";
			}),
	};
});
