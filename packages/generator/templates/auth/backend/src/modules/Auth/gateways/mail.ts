import { bind, gateway } from "@psytogen/flow";
import { AUTH_MAIL } from "../../../providers/env/env.ts";
import { development } from "../adapters/mail/development/index.ts";
import { resend } from "../adapters/mail/resend/index.ts";
import { mailPort } from "../ports/mail.ts";

// psytogen:imports

const bound = bind(
	mailPort,
	{
		development,
		resend,
		// psytogen:adapters
	},
	AUTH_MAIL,
);

export const mailReady = bound.ready;

export const mail = gateway(bound.send, {
	sends: true,
	reaches: "the mail port's adapters",
});
