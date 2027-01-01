import { Effect } from "effect";
import { test } from "vitest";
import { mailPort } from "../../../ports/mail.ts";
import { development } from "./index.ts";

test("the adapter holds its port's contract", async () => {
	await Effect.runPromise(mailPort.contract(development.make()));
});
