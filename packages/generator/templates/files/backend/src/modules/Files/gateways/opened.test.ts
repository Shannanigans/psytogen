import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { opened } from "./opened.ts";

afterEach(() => vi.unstubAllEnvs());

test("a person's id or a hash that would leave a key's prefix opens nothing, and the store is not asked", async () => {
	vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:1");
	vi.stubEnv("S3_REGION", "auto");
	vi.stubEnv("S3_BUCKET", "files");
	vi.stubEnv("S3_ACCESS_KEY_ID", "a-fake-key-of-the-host");
	vi.stubEnv("S3_SECRET_ACCESS_KEY", "a-fake-secret-for-this-test");
	const hash = "a".repeat(64);
	const ran = (person: string, sha256: string) =>
		Effect.runPromise(Effect.result(opened(person, sha256)));
	expect(await ran("bob", hash)).toMatchObject({
		_tag: "Failure",
		failure: { kind: "unavailable" },
	});
	for (const [person, sha256] of [
		["bob", `../ada/${hash}`],
		["bob", hash.toUpperCase()],
		["bob", ""],
		["../ada", hash],
	] as const) {
		expect(await ran(person, sha256)).toMatchObject({
			_tag: "Success",
			success: undefined,
		});
	}
});
