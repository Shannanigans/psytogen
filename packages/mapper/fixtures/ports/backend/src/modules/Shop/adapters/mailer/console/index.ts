import { adapter } from "@psytogen/flow";
import { Effect } from "effect";
import { mailerPort } from "../../../ports/mailer.ts";

export const console = adapter(mailerPort, "console", () => ({
	send: () => Effect.void,
}));
