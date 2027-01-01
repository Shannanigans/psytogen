import { bind, gateway } from "@psytogen/flow";
import { MAILING_LIST_MAIL, readConfig } from "../../../providers/env/env.ts";
import { development } from "../adapters/mail/development/index.ts";
import { resend } from "../adapters/mail/resend/index.ts";
import { mailPort } from "../ports/mail.ts";

// psytogen:imports

const adapters = {
	development,
	resend,
	// psytogen:adapters
};

const bound = bind(mailPort, adapters, MAILING_LIST_MAIL);

export const mail = gateway(bound.send, {
	sends: true,
	reaches: "the mail port's adapters",
});

export function verifyMail(): void {
	const chosen = readConfig(MAILING_LIST_MAIL);
	const named = Object.entries(adapters).find(([name]) => name === chosen);
	if (named === undefined) {
		throw new Error(
			`MAILING_LIST_MAIL names no adapter; next: choose one of ${Object.keys(adapters).join(", ")}`,
		);
	}
	named[1].make();
}
