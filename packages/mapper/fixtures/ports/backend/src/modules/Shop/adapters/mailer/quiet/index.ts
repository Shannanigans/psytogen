import { adapter } from "@psytogen/flow";
import { Effect } from "effect";
import { mailerPort } from "../../../ports/mailer.ts";

export const quiet = adapter(mailerPort, "quiet", () => ({
	send: () => Effect.void,
}));
