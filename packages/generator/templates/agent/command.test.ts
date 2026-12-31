import { expect, test } from "vitest";
import { command, USAGE } from "./configure.ts";

async function ran(args: string[]) {
	let out = "";
	let err = "";
	const code = await command.run({
		args,
		stdout: { write: (text: string) => (out += text) },
		stderr: { write: (text: string) => (err += text) },
	});
	return { code, out, err };
}

test("an input that does not decode is refused with exit 2, nothing run, and the usage names each form of a caller", async () => {
	for (const args of [[], ["--help"], ["{}", "{}"], ['{"id":"support"}']]) {
		const { code, out, err } = await ran(args);
		expect(code).toBe(2);
		expect(out).toBe("");
		expect(err).toContain("give its input as one JSON argument");
		expect(err.endsWith(`${USAGE}\n`)).toBe(true);
	}
	for (const form of [
		"user:<id>",
		"role:<name>",
		"signed-in",
		"--as <user id>",
	]) {
		expect(USAGE).toContain(form);
	}
});
