import { adapter } from "@psytogen/flow";
import { Effect } from "effect";
import { paymentsPort } from "../../../ports/payments.ts";

export const card = adapter(paymentsPort, "card", () => ({
	charge: () => Effect.succeed("c-1"),
}));
