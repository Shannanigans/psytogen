import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adapter } from "@psytogen/flow";
import { Effect } from "effect";
import { environment } from "../../../../../providers/env/env.ts";
import { type Mail, mailPort } from "../../../ports/mail.ts";

export const WRITTEN = join(import.meta.dirname, "../../../../../../.mail");

/** Sends nothing: each message is a file of `backend/.mail`, since a log must hold no address. */
export const development = adapter(mailPort, "development", (): Mail => {
	if (environment() === "production") {
		throw new Error(
			"MAILING_LIST_MAIL is development, which sends nothing, and the server runs in production; next: set it to resend",
		);
	}
	return {
		send: ({ to, subject, text, headers = {}, key }) =>
			Effect.sync(() => {
				mkdirSync(WRITTEN, { recursive: true });
				writeFileSync(
					join(WRITTEN, `${key}.txt`),
					`${Object.entries({ To: to, Subject: subject, ...headers })
						.map(([name, value]) => `${name}: ${value}\n`)
						.join("")}\n${text}`,
				);
				return "sent" as const;
			}),
	};
});
