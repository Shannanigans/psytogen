import { Effect } from "effect";
import { test } from "vitest";
import { mailerPort } from "../../../ports/mailer.ts";
import { console } from "./index.ts";

test("the adapter holds its port's contract", async () => {
	await Effect.runPromise(mailerPort.contract(console.make()));
});
