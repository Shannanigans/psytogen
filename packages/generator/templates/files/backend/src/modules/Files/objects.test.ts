import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { FILE_TYPES } from "../Journal/limits.ts";
import {
	bytesOf,
	mediaTypeOf,
	objectStore,
	personOf,
	withStore,
} from "./objects.ts";

afterEach(() => vi.unstubAllEnvs());

const bytes = (...values: number[]) => Uint8Array.from(values);

test("each kind kept is read from its first bytes alone, and anything else is none", () => {
	const read = [
		bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0),
		bytes(0xff, 0xd8, 0xff, 0xe0),
		bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50),
		new TextEncoder().encode("%PDF-1.7"),
	].map(mediaTypeOf);
	expect(read).toEqual([...FILE_TYPES]);
	for (const other of [
		new TextEncoder().encode("<svg/>"),
		bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20),
		bytes(0x89, 0x50),
		bytes(),
	]) {
		expect(mediaTypeOf(other)).toBeUndefined();
	}
});

test("a file's key holds a person's id alone: another kind of party, or an id that would leave its prefix, holds none", () => {
	expect(personOf("user:Ab3_x-9")).toBe("Ab3_x-9");
	for (const party of [
		"outside:Hooks.github/acme",
		"agent:helper",
		"flow:Order.fulfil:1",
		"user:../bob",
		"user:ada/../bob",
		"user:",
		"ada",
	]) {
		expect(personOf(party)).toBeUndefined();
	}
});

test("outside development each setting is required and the development key and secret refused, the secret never in the words", () => {
	const fake = "a-fake-secret-for-this-test";
	const settled = (key: string | undefined, secret = fake) => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("S3_ENDPOINT", "https://store.example.test");
		vi.stubEnv("S3_REGION", "auto");
		vi.stubEnv("S3_BUCKET", "files");
		vi.stubEnv("S3_ACCESS_KEY_ID", key);
		vi.stubEnv("S3_SECRET_ACCESS_KEY", secret);
		try {
			return objectStore().accessKeyId;
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
	};
	expect(settled("a-fake-key-of-the-host")).toBe("a-fake-key-of-the-host");
	for (const [key, words] of [
		["GK000000000000000000000001", "S3_ACCESS_KEY_ID is the development one"],
		[undefined, "S3_ACCESS_KEY_ID"],
	] as const) {
		const refused = settled(key);
		expect(refused).toContain(words);
		expect(refused).not.toContain(fake);
	}
	const development = `${"0".repeat(63)}1`;
	const refused = settled("a-fake-key-of-the-host", development);
	expect(refused).toContain("S3_SECRET_ACCESS_KEY is the development one");
	expect(refused).not.toContain(development);
});

test("a body is read whole only when it holds the size stated, and never past the first chunk beyond it", async () => {
	let pulled = 0;
	const body = (...chunks: number[]) => ({
		async *[Symbol.asyncIterator]() {
			for (const size of chunks) {
				pulled += 1;
				yield new Uint8Array(size);
			}
		},
	});
	expect(await bytesOf(body(3, 2), 5)).toEqual(new Uint8Array(5));
	expect(await bytesOf(body(3), 5)).toBeUndefined();
	pulled = 0;
	expect(await bytesOf(body(3, 3, 1_000_000), 5)).toBeUndefined();
	expect(pulled).toBe(2);
});

test("a store that cannot be reached is named by its error's code alone, never its address", async () => {
	vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:1");
	vi.stubEnv("S3_REGION", "auto");
	vi.stubEnv("S3_BUCKET", "files");
	vi.stubEnv("S3_ACCESS_KEY_ID", "a-fake-key-of-the-host");
	vi.stubEnv("S3_SECRET_ACCESS_KEY", "a-fake-secret-for-this-test");
	const reached = await Effect.runPromise(
		Effect.result(
			withStore((s3, bucket) =>
				s3.send(new HeadBucketCommand({ Bucket: bucket })),
			),
		),
	);
	expect(reached).toMatchObject({
		_tag: "Failure",
		failure: "object storage could not be reached: ECONNREFUSED",
	});
});
