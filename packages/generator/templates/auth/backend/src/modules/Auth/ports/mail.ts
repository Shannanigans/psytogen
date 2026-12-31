import { port, type Refusal } from "@psytogen/flow";
import { refuseAndTell } from "@psytogen/runtime";
import { Effect } from "effect";

export type Message = {
	readonly to: string;
	readonly subject: string;
	readonly text: string;
};

/** `why` goes to the server's log: it names no address and quotes nothing of the message. */
export const notSent = (why: string) =>
	refuseAndTell(
		`an email was not sent: ${why}; next: read its log at the email service, and check AUTH_MAIL and that adapter's settings (.env.example names each)`,
		"the email was not sent",
		"ask for another in a few minutes",
		"unavailable",
	);

export interface Mail {
	readonly ready: () => Effect.Effect<void>;
	readonly send: (message: Message) => Effect.Effect<void, Refusal>;
}

const contract = (adapter: Mail) =>
	Effect.gen(function* () {
		yield* adapter.ready();
		yield* adapter.send({
			to: "contract@example.com",
			subject: "The contract",
			text: "Sent by the port's contract.",
		});
	});

export const mailPort = port("mail", contract);
