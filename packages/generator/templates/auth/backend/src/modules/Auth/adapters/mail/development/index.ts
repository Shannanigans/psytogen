import { adapter } from "@psytogen/flow";
import { Effect } from "effect";
import { environment } from "../../../../../providers/env/env.ts";
import { type Mail, mailPort } from "../../../ports/mail.ts";

export const development = adapter(
	mailPort,
	"development",
	(): Mail => ({
		ready: () =>
			environment() === "production"
				? Effect.die(
						new Error(
							"AUTH_MAIL is development, which sends nothing and prints each message, its link too, and the server runs in production; next: set AUTH_MAIL to an adapter that sends, as resend (.env.example names it)",
						),
					)
				: Effect.void,
		send: ({ to, subject, text }) =>
			Effect.sync(() => {
				process.stdout.write(
					`mail: not sent, printed in its place\nTo: ${to}\nSubject: ${subject}\n\n${text}\n\n`,
				);
			}),
	}),
);
