import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { mailPort } from "../../../ports/mail.ts";
import { development } from "./index.ts";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

test("the adapter holds its port's contract, printing the message", async () => {
	vi.stubEnv("NODE_ENV", "development");
	const written = vi.spyOn(process.stdout, "write").mockReturnValue(true);
	await Effect.runPromise(mailPort.contract(development.make()));
	expect(written.mock.calls.join("")).toContain("Sent by the port's contract.");
});

test("a server in production refuses it, naming the setting", async () => {
	vi.stubEnv("NODE_ENV", "production");
	await expect(Effect.runPromise(development.make().ready())).rejects.toThrow(
		/^AUTH_MAIL is development/,
	);
});
