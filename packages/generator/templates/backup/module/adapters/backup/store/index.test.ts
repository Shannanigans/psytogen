import type { S3Client } from "@aws-sdk/client-s3";
import { Effect, Redacted } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { keepSchedule, listCopies } from "../../../gateways/backup.ts";
import { backupPort } from "../../../ports/backup.ts";
import { store } from "./index.ts";

const objects = new Map<string, Buffer>();
const loaded: string[] = [];
let cut = false;

vi.mock("../../../../Files/objects.ts", () => {
	const parts = new Map<string, Buffer[]>();
	const send = async (command: {
		constructor: { name: string };
		input: never;
	}) => {
		const { Key, UploadId, Body, StartAfter, MaxKeys } = command.input as {
			Key: string;
			UploadId: string;
			Body: Buffer;
			StartAfter?: string;
			MaxKeys: number;
		};
		switch (command.constructor.name) {
			case "CreateMultipartUploadCommand":
				parts.set(Key, []);
				return { UploadId: Key };
			case "UploadPartCommand":
				parts.get(UploadId)?.push(Body);
				return { ETag: "a" };
			case "CompleteMultipartUploadCommand":
				objects.set(Key, Buffer.concat(parts.get(UploadId) ?? []));
				return {};
			case "GetObjectCommand":
				return {
					Body: (async function* () {
						yield objects.get(Key);
					})(),
				};
			case "ListObjectsV2Command": {
				const after = [...objects.keys()]
					.sort()
					.filter((each) => StartAfter === undefined || each > StartAfter);
				return {
					Contents: after
						.slice(0, MaxKeys)
						.map((each) => ({ Key: each, Size: objects.get(each)?.length })),
					IsTruncated: after.length > MaxKeys,
				};
			}
			case "DeleteObjectCommand":
				objects.delete(Key);
				return {};
			default:
				return {};
		}
	};
	return {
		withStore: <A>(use: (s3: S3Client, bucket: string) => Promise<A>) =>
			Effect.tryPromise({
				try: () => use({ send } as unknown as S3Client, "a-bucket"),
				catch: String,
			}),
	};
});

vi.mock("../../../rows.ts", () => ({
	linesOf: async function* () {
		yield "a row";
		if (cut) throw new Error("a row's own words");
	},
	load: async (_url: string, lines: AsyncIterable<string>) => {
		for await (const line of lines) loaded.push(line);
		return [];
	},
}));

vi.mock("../../../beside.ts", () => ({
	besideOf: async (_live: unknown, use: (url: string) => Promise<unknown>) => {
		await use("postgres://localhost/beside");
		return Redacted.make("postgres://localhost/beside");
	},
}));

beforeEach(() => {
	vi.stubEnv("DATABASE_URL", "postgres://localhost/shop");
	vi.stubEnv("BACKUP_KEY", "an-obviously-fake-key-of-32-characters");
});

afterEach(() => {
	objects.clear();
	loaded.length = 0;
	cut = false;
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

test("the adapter holds its port's contract, a restore given what was copied", async () => {
	await Effect.runPromise(backupPort.contract(store.make()));
	expect(loaded).toEqual(["a row"]);
});

test("a copy cut short is never listed, and what stopped it is told without its words", async () => {
	cut = true;
	const logged = vi.spyOn(console, "error").mockReturnValue();
	await Effect.runPromise(Effect.flip(store.make().take(new Date())));
	expect(logged.mock.calls.join()).toContain(
		"no copy of the database was taken",
	);
	expect(logged.mock.calls.join()).not.toContain("a row's own words");
	expect(await Effect.runPromise(store.make().list())).toEqual({ copies: [] });
});

test("a copy past its time is removed though none can be taken", async () => {
	cut = true;
	vi.spyOn(console, "error").mockReturnValue();
	objects.set("backups/20200101T000000Z-20200128T000000Z", Buffer.from("a"));
	await Effect.runPromise(keepSchedule() as Effect.Effect<number>);
	expect([...objects.keys()]).toEqual([]);
});

test("an object whose name holds no time is no copy", async () => {
	objects.set("backups/20209999T000000Z-20200128T000000Z", Buffer.from("a"));
	expect(await Effect.runPromise(store.make().list())).toEqual({ copies: [] });
});

test("a list goes on from its cursor", async () => {
	for (let at = 0; at < 101; at++) {
		const day = String(at).padStart(4, "0");
		objects.set(
			`backups/${day}0101T000000Z-99990101T000000Z`,
			Buffer.from("a"),
		);
	}
	const first = await Effect.runPromise(store.make().list());
	expect(first.copies).toHaveLength(100);
	const rest = await Effect.runPromise(store.make().list(first.next));
	expect(rest.copies.map(({ id }) => id)).toEqual([
		"01000101T000000Z-99990101T000000Z",
	]);
	expect(rest.next).toBeUndefined();
});

test("a copy sealed by the key before is listed as one that opens, and restored, while that key is given, and neither without it; a new copy is sealed by the new one alone", async () => {
	vi.spyOn(console, "error").mockReturnValue();
	const until = new Date(Date.now() + 3_600_000);
	const { id } = await Effect.runPromise(store.make().take(until));
	const opens = async () => {
		const { copies } = await Effect.runPromise(
			listCopies() as ReturnType<ReturnType<typeof store.make>["list"]>,
		);
		return copies;
	};
	const restored = () =>
		Effect.runPromise(Effect.result(store.make().restore(id)));
	vi.stubEnv("BACKUP_KEY", "another-obviously-fake-key-of-40-characters");
	expect(await opens()).toMatchObject([{ id, opens: false }]);
	expect(await restored()).toMatchObject({
		failure: { reason: expect.stringContaining("neither BACKUP_KEY nor") },
	});
	vi.stubEnv("BACKUP_KEY_BEFORE", "an-obviously-fake-key-of-32-characters");
	expect(await opens()).toMatchObject([{ id, opens: true }]);
	expect(await restored()).toHaveProperty("success");
	objects.clear();
	await Effect.runPromise(store.make().take(until));
	vi.stubEnv("BACKUP_KEY_BEFORE", undefined);
	expect(await opens()).toMatchObject([{ opens: true }]);
});

test("a key not set is said by name", async () => {
	vi.stubEnv("BACKUP_KEY", undefined);
	const logged = vi.spyOn(console, "error").mockReturnValue();
	await Effect.runPromise(Effect.flip(store.make().take(new Date())));
	expect(logged.mock.calls.join()).toContain("BACKUP_KEY is not set");
});

test("production refuses the development key, and any key too short", async () => {
	vi.stubEnv("NODE_ENV", "production");
	vi.stubEnv("BACKUP_KEY", "a-development-backup-key-no-secret");
	await expect(Effect.runPromise(store.make().ready())).rejects.toThrow(
		/^BACKUP_KEY is the development one/,
	);
	vi.stubEnv("BACKUP_KEY", "short");
	await expect(Effect.runPromise(store.make().ready())).rejects.toThrow(
		/^BACKUP_KEY is shorter/,
	);
	vi.stubEnv("BACKUP_KEY", "an-obviously-fake-key-of-32-characters");
	vi.stubEnv("BACKUP_KEY_BEFORE", "a-development-backup-key-no-secret");
	await expect(Effect.runPromise(store.make().ready())).rejects.toThrow(
		/^BACKUP_KEY_BEFORE is the development one/,
	);
});
