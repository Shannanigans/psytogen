import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { mail } from "../gateways/mail.ts";

export const sendMail = service({
	name: "sendMail",
	description:
		"Sends one email. It asks no rule and no surface offers it: Auth's own code runs it.",
	input: Schema.Struct({
		to: Schema.String,
		subject: Schema.String,
		text: Schema.String,
	}),
	run: (message) =>
		Effect.gen(function* () {
			yield* mail(message);
		}),
});
