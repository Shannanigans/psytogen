import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { printedBy } from "./terminal.ts";

afterEach(() => vi.unstubAllEnvs());

test("a program that does not end is stopped and refused, never read as an answer", async () => {
	const waiting = printedBy("sh", ["-c", "echo '{}'; exec sleep 20"], 0.2);
	expect(await Effect.runPromise(Effect.flip(waiting))).toMatchObject({
		reason: expect.stringContaining("did not end within 0.2 s"),
	});
});

test("a program is not told the shell's own variable _, which names what started this project and not the program", async () => {
	vi.stubEnv("_", process.execPath);
	const told = printedBy(process.execPath, ["-p", "'_' in process.env"]);
	expect(await Effect.runPromise(told)).toBe("false\n");
});
