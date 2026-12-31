import { Effect } from "effect";
import { test } from "vitest";
import { paymentsPort } from "../../../ports/payments.ts";
import { fake } from "./index.ts";

test("the adapter holds its port's contract", async () => {
	await Effect.runPromise(paymentsPort.contract(fake.make()));
});
