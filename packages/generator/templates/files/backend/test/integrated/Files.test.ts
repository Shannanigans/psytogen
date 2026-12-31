import { randomBytes, randomUUID } from "node:crypto";
import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { type SentFile, said, userParty } from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { afterAll, expect, test } from "vitest";
import { createAuth } from "../../src/modules/Auth/auth.ts";
import { hashOf } from "../../src/modules/Auth/keys.ts";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { FILES_PATH } from "../../src/modules/Files/bytes.ts";
import { erase } from "../../src/modules/Files/gateways/erase.ts";
import { put } from "../../src/modules/Files/gateways/put.ts";
import { read } from "../../src/modules/Files/gateways/read.ts";
import {
	erasedKey,
	filesOf,
	sha256Of,
	withStore,
} from "../../src/modules/Files/objects.ts";
import { NOT_KEPT } from "../../src/modules/Files/rule.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import { mountStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

const people: string[] = [];
const marked: [string, string][] = [];

const person = (): string => {
	const id = `t${randomUUID().replaceAll("-", "")}`;
	people.push(id);
	return id;
};

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const kept = async (id: string, size = 300): Promise<SentFile> => {
	const bytes = randomBytes(size);
	bytes.set(PNG);
	const file = await Effect.runPromise(put(id, bytes));
	expect(file).toEqual({
		sha256: sha256Of(bytes),
		mediaType: "image/png",
		size,
	});
	marked.push([id, file.sha256]);
	return { by: userParty(id), ...file };
};

const reads = (file: SentFile) => Effect.runPromise(Effect.result(read(file)));

afterAll(async () => {
	await Effect.runPromise(
		withStore(async (s3, bucket) => {
			for (const id of people) {
				const page = await s3.send(
					new ListObjectsV2Command({ Bucket: bucket, Prefix: filesOf(id) }),
				);
				const keys = [
					...(page.Contents ?? []).flatMap((object) =>
						object.Key === undefined ? [] : [object.Key],
					),
					...marked.flatMap(([who, sha256]) =>
						who === id ? [erasedKey(id, sha256)] : [],
					),
				];
				if (keys.length > 0) {
					await s3.send(
						new DeleteObjectsCommand({
							Bucket: bucket,
							Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
						}),
					);
				}
			}
		}),
	);
});

test("a person's file is read back whole; a size the store does not hold is refused before its body; another party reads none of it", async () => {
	const ada = person();
	const file = await kept(ada);
	const back = await reads(file);
	expect(back._tag === "Success" && back.success.state).toBe("present");
	expect(
		back._tag === "Success" && back.success.state === "present"
			? sha256Of(back.success.bytes)
			: undefined,
	).toBe(file.sha256);
	expect(await reads({ ...file, size: file.size + 1 })).toMatchObject({
		_tag: "Failure",
		failure: `object storage holds ${file.size} bytes for it, not the ${file.size + 1} its message names`,
	});
	expect(
		await reads({ ...file, by: "outside:Hooks.github/acme" }),
	).toMatchObject({
		_tag: "Failure",
		failure:
			"only a person's files are kept, and this one names no person's id a key may hold",
	});
	expect(
		await reads({ ...file, sha256: `../${file.sha256.slice(3)}` }),
	).toMatchObject({
		_tag: "Failure",
		failure: "its hash is no SHA-256 in lowercase hex, and no key holds it",
	});
	expect(await reads({ ...file, by: userParty(person()) })).toMatchObject({
		_tag: "Failure",
		failure: "it is not in object storage and was never erased",
	});
});

test("erase deletes every file of the person and marks each, so each reads erased; another person's stays; a file never kept reads lost, never erased", async () => {
	const ada = person();
	const bob = person();
	const first = await kept(ada);
	const second = await kept(ada, 10);
	const bobs = await kept(bob);
	expect(await Effect.runPromise(erase(ada))).toBe(2);
	for (const file of [first, second]) {
		expect(await reads(file)).toMatchObject({
			_tag: "Success",
			success: { state: "erased" },
		});
	}
	const left = await reads(bobs);
	expect(left._tag === "Success" && left.success.state).toBe("present");
	expect(await Effect.runPromise(erase(ada))).toBe(0);
	const never = { ...first, sha256: sha256Of(randomBytes(8)) };
	expect(await reads(never)).toMatchObject({
		_tag: "Failure",
		failure: "it is not in object storage and was never erased",
	});
	expect(
		await Effect.runPromise(Effect.result(erase(`../${bob}`))),
	).toMatchObject({
		_tag: "Failure",
		failure: "erase takes a person's id, and this is none a key may hold",
	});
});

test("erase pages the person's files by the list's cursor to the end", async () => {
	const ada = person();
	const files: SentFile[] = [];
	for (const size of [10, 11, 12, 13, 14]) files.push(await kept(ada, size));
	expect(await Effect.runPromise(erase(ada, 2))).toBe(5);
	for (const file of files) {
		expect(await reads(file)).toMatchObject({
			_tag: "Success",
			success: { state: "erased" },
		});
	}
});

test("over HTTP a file is opened by the person who keeps it alone, by session and by key, to be saved and never shown; an admin, a stranger, a person who keeps none, a hash nobody keeps and one of another form are answered alike; one two people keep outlives the erasure of either's", () =>
	withTestDatabase(async (url) => {
		const pool = new pg.Pool({ connectionString: url });
		const app = buildApp(createAuth(prismaClient(pool)));
		await mountStore(registrations, {
			url,
			sessions: true,
			callerStatement,
			closing: (stop) => app.addHook("onClose", stop),
			close: () => app.close(),
		});
		try {
			const base = await app.listen({ port: 0, host: "127.0.0.1" });
			const person = async (name: string) => {
				const answer = await signedUp(app, pool, {
					email: `${name}@example.com`,
					password: "a-long-enough-password",
					name,
				});
				const id: string = answer.json().user.id;
				people.push(id);
				const cookie = answer.cookies
					.map((each) => `${each.name}=${each.value}`)
					.join("; ");
				return { id, cookie };
			};
			const ada = await person("ada");
			const bob = await person("bob");
			const root = await person("root");
			await pool.query(`UPDATE "user" SET role = $2 WHERE id = $1`, [
				root.id,
				ADMIN,
			]);
			const key = `an-obviously-fake-key-${randomUUID()}`;
			await pool.query(
				`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k', $1, 'k', $2)`,
				[ada.id, hashOf(key)],
			);
			const asked = (sha256: string, headers: Record<string, string>) =>
				fetch(new URL(`${FILES_PATH}/${sha256}`, base), { headers });
			const answered = async (
				sha256: string,
				headers: Record<string, string>,
			) => {
				const answer = await asked(sha256, headers);
				return {
					status: answer.status,
					type: answer.headers.get("content-type"),
					body: await answer.text(),
				};
			};
			const bytes = randomBytes(200_000);
			bytes.set(PNG);
			const { sha256 } = await Effect.runPromise(put(ada.id, bytes));
			marked.push([ada.id, sha256]);

			for (const headers of [
				{ cookie: ada.cookie },
				{ authorization: `Bearer ${key}` },
				{ cookie: ada.cookie, range: "bytes=0-9" },
			]) {
				const answer = await asked(sha256, headers);
				expect(answer.status).toBe(200);
				expect(sha256Of(new Uint8Array(await answer.arrayBuffer()))).toBe(
					sha256,
				);
				expect(Object.fromEntries(answer.headers)).toMatchObject({
					"content-type": "image/png",
					"content-length": "200000",
					"content-disposition": `attachment; filename="${sha256}.png"`,
					"x-content-type-options": "nosniff",
					"cache-control": "private, no-store",
				});
			}

			const none = {
				status: 404,
				type: "application/json; charset=utf-8",
				body: JSON.stringify({ message: said(NOT_KEPT) }),
			};
			for (const [hash, headers] of [
				[sha256, { cookie: bob.cookie }],
				[sha256, { cookie: root.cookie }],
				[sha256, {}],
				[sha256, { authorization: "Bearer an-obviously-fake-key" }],
				[sha256Of(randomBytes(8)), { cookie: ada.cookie }],
				["x", { cookie: ada.cookie }],
				[sha256.toUpperCase(), { cookie: ada.cookie }],
				[`..%2F${ada.id}%2F${sha256}`, { cookie: bob.cookie }],
				["%20", { cookie: ada.cookie }],
			] as [string, Record<string, string>][]) {
				expect(await answered(hash, headers)).toEqual(none);
			}

			await Effect.runPromise(put(bob.id, bytes));
			marked.push([bob.id, sha256]);
			await Effect.runPromise(erase(ada.id));
			expect(await answered(sha256, { cookie: ada.cookie })).toEqual(none);
			expect(await answered(sha256, { cookie: root.cookie })).toEqual(none);
			const bobs = await asked(sha256, { cookie: bob.cookie });
			expect(sha256Of(new Uint8Array(await bobs.arrayBuffer()))).toBe(sha256);
		} finally {
			await app.close();
			await endPool(pool);
		}
	}));
