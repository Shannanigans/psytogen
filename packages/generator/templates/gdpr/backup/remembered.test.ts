import type { S3Client } from "@aws-sdk/client-s3";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SCHEDULE } from "../schedule.ts";
import {
	forgetNotes,
	notesSince,
	rememberErased,
	rememberRequest,
} from "./remembered.ts";

const DAY = 24 * 3_600_000;
const objects = new Map<string, { body: Buffer; at: Date }>();
const store = { denies: false };

vi.mock("../../Files/objects.ts", async (actual) => {
	const send = async (command: {
		constructor: { name: string };
		input: { Key: string; Body: Buffer };
	}) => {
		const { Key, Body } = command.input;
		switch (command.constructor.name) {
			case "PutObjectCommand":
				objects.set(Key, { body: Body, at: new Date() });
				return {};
			case "GetObjectCommand":
				return {
					Body: (async function* () {
						yield objects.get(Key)?.body;
					})(),
				};
			case "ListObjectsV2Command":
				return {
					Contents: [...objects].map(([each, { at }]) => ({
						Key: each,
						LastModified: at,
					})),
				};
			default:
				if (store.denies) throw new Error("denied");
				objects.delete(Key);
				return {};
		}
	};
	return {
		...(await actual<object>()),
		withStore: <A>(use: (s3: S3Client, bucket: string) => Promise<A>) =>
			Effect.tryPromise({
				try: () => use({ send } as unknown as S3Client, "a-bucket"),
				catch: () => "object storage failed",
			}),
	};
});

beforeEach(() => {
	vi.stubEnv("BACKUP_KEY", "an-obviously-fake-key-of-32-characters");
	objects.clear();
});
afterEach(() => vi.unstubAllEnvs());

const remembered = (person: string) =>
	Effect.runPromise(
		rememberErased(person, {} as Parameters<typeof rememberErased>[1]),
	);

test("a note outlives every copy that may hold its person, and one whose time does not read", async () => {
	expect(await remembered("ada")).toBeUndefined();
	const longest = Math.max(...SCHEDULE.map(({ keptDays }) => keptDays));
	const after = (days: number) => new Date(Date.now() + days * DAY);
	const forgotten = async (now: Date, ...copies: string[]) => {
		await Effect.runPromise(
			forgetNotes(
				copies.map((takenAt) => ({ id: "a", takenAt, until: "", bytes: 0 })),
				now,
			),
		);
		return objects.size === 0;
	};
	expect(await forgotten(after(longest + 0.9))).toBe(false);
	const past = after(longest + 1.1);
	expect(await forgotten(past, after(-1).toISOString())).toBe(false);
	expect(await forgotten(past, "no time")).toBe(false);
	const log = vi.spyOn(console, "error").mockReturnValue();
	store.denies = true;
	expect(await forgotten(past)).toBe(false);
	expect(log.mock.calls.join()).toContain("notes past their time were not");
	store.denies = false;
	log.mockRestore();
	expect(await forgotten(past)).toBe(true);
});

test("a note names nobody without the key, one that does not open stops the reading, and one by the key before opens while that is given, its person told once", async () => {
	await remembered("ada");
	const kept = [...objects].map(
		([key, { body }]) => `${key}${body.toString("latin1")}`,
	);
	expect(kept).toHaveLength(1);
	expect(kept.join()).not.toContain("ada");
	const read = () => Effect.runPromise(Effect.result(notesSince(new Date(0))));
	const erased = (person: string) => ({ person, state: "erased" });
	expect(await read()).toMatchObject({ success: [erased("ada")] });
	vi.stubEnv("BACKUP_KEY", "another-obviously-fake-key-of-40-characters");
	expect(await read()).toMatchObject({ failure: { kind: "unavailable" } });
	vi.stubEnv("BACKUP_KEY_BEFORE", "an-obviously-fake-key-of-32-characters");
	await remembered("ada");
	await remembered("bob");
	expect(objects.size).toBe(3);
	expect(await read()).toMatchObject({
		success: [erased("ada"), erased("bob")],
	});
});

test("where a person stands is their latest request, called off after it was asked, erased after all, whichever key noted it and whichever landed last", async () => {
	const note = (
		person: string,
		state: "asked" | "cancelled",
		day: number,
		key: "first" | "second",
		after = day,
	) => {
		vi.stubEnv("BACKUP_KEY", `an-obviously-fake-key-the-${key}-of-two`);
		return Effect.runPromise(
			rememberRequest(
				{
					person,
					state,
					askedAt: `2030-01-0${day}T00:00:00.000Z`,
					runsAt: `2030-01-1${day}T00:00:00.000Z`,
				},
				{ after: `2030-01-0${after}T00:00:00.000Z` },
			),
		);
	};
	await note("said-no", "cancelled", 1, "second");
	await note("said-no", "asked", 1, "first");
	await note("said-no", "asked", 1, "second");
	await note("asked-again", "asked", 2, "second");
	await note("asked-again", "cancelled", 1, "first");
	await note("no-twice", "cancelled", 1, "second");
	await note("no-twice", "asked", 2, "second", 1);
	await note("no-twice", "cancelled", 2, "second");
	await note("no-twice", "cancelled", 1, "second");
	await remembered("erased");
	await note("erased", "asked", 3, "first");
	await note("erased", "cancelled", 3, "second");
	vi.stubEnv("BACKUP_KEY_BEFORE", "an-obviously-fake-key-the-first-of-two");
	const notes = await Effect.runPromise(notesSince(new Date(0)));
	expect(notes).toHaveLength(4);
	expect(notes).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ person: "said-no", state: "cancelled" }),
			{
				person: "asked-again",
				state: "asked",
				askedAt: "2030-01-02T00:00:00.000Z",
				runsAt: "2030-01-12T00:00:00.000Z",
			},
			expect.objectContaining({
				person: "no-twice",
				state: "cancelled",
				askedAt: "2030-01-02T00:00:00.000Z",
			}),
			{ person: "erased", state: "erased" },
		]),
	);
	const held = objects.size;
	await note("said-no", "asked", 4, "second", 1);
	expect(objects.size).toBe(held - 1);
});
