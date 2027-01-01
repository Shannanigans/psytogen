import { port } from "@psytogen/flow";
import { Effect } from "effect";

export interface Message {
	readonly to: string;
	readonly subject: string;
	readonly text: string;
	/** The same on every attempt at one message, so a repeat is dropped. */
	readonly key: string;
}

export type Sent = "sent" | "refused" | "unreachable";

export interface Mail {
	/** Why a message was not sent goes to the log and names no address. */
	readonly send: (message: Message) => Effect.Effect<Sent>;
}

const contract = (adapter: Mail) =>
	Effect.gen(function* () {
		const sent = yield* adapter.send({
			to: "contract@example.com",
			subject: "The contract",
			text: "Sent by the port's contract.",
			key: "contract",
		});
		if (sent !== "sent") {
			return yield* Effect.die(new Error(`send answered ${sent}`));
		}
	});

export const mailPort = port("mail", contract);
