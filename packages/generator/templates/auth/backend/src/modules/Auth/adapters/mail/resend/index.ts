import { adapter } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import {
	MAIL_FROM,
	RESEND_API_KEY,
	readConfig,
} from "../../../../../providers/env/env.ts";
import { type Mail, mailPort, notSent } from "../../../ports/mail.ts";

const EMAILS = "https://api.resend.com/emails";

export const TIMEOUT = 10_000;

/** Resend's message may quote the address it was given; its name for the error does not. */
async function refusalOf(response: Response): Promise<string> {
	const answer = (await response.json().catch(() => undefined)) as
		| { readonly name?: unknown }
		| undefined;
	const name = String(answer?.name ?? "");
	return `Resend answered ${response.status}${/^[a-z_]{1,50}$/.test(name) ? ` ${name}` : ""}`;
}

export const resend = adapter(mailPort, "resend", (): Mail => {
	const key = readConfig(RESEND_API_KEY);
	const from = readConfig(MAIL_FROM);
	return {
		ready: () => Effect.void,
		send: ({ to, subject, text }) =>
			Effect.gen(function* () {
				const refused = yield* Effect.tryPromise({
					try: async () => {
						const response = await fetch(EMAILS, {
							method: "POST",
							redirect: "error",
							signal: AbortSignal.timeout(TIMEOUT),
							headers: {
								authorization: `Bearer ${Redacted.value(key)}`,
								"content-type": "application/json",
							},
							body: JSON.stringify({ from, to, subject, text }),
						});
						if (!response.ok) return refusalOf(response);
						await response.body?.cancel();
						return undefined;
					},
					catch: (error) =>
						error instanceof Error && error.name === "TimeoutError"
							? `Resend did not answer in ${TIMEOUT / 1000} seconds`
							: "Resend was not reached",
				}).pipe(Effect.catch(Effect.succeed));
				if (refused !== undefined) yield* notSent(refused);
			}),
	};
});
