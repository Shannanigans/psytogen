import { adapter } from "@psytogen/flow";
import { Effect } from "effect";
import { paymentsPort } from "../../../ports/payments.ts";

export const fake = adapter(paymentsPort, "fake", () => ({
	charge: () => Effect.succeed("p-1"),
}));
