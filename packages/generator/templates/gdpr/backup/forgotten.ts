import {
	DeleteObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { Effect, Redacted } from "effect";
import { afterAll } from "vitest";
import { DEVELOPMENT_KEY } from "../src/modules/Backup/stored.ts";
import { withStore } from "../src/modules/Files/objects.ts";
import { DATABASE_URL, readConfig } from "../src/providers/env/env.ts";

process.env.BACKUP_KEY ||= DEVELOPMENT_KEY;

const noted = new Set<string>();

const send = S3Client.prototype.send as (...given: unknown[]) => unknown;

Object.assign(S3Client.prototype, {
	send(this: S3Client, ...given: unknown[]) {
		const [command] = given;
		const key =
			command instanceof PutObjectCommand ? command.input.Key : undefined;
		if (key?.startsWith("remembered/")) noted.add(key);
		return send.apply(this, given);
	},
});

afterAll(async () => {
	if (noted.size === 0) return;
	const { turnOn } = await import("./copied.ts");
	const end = await turnOn(Redacted.value(readConfig(DATABASE_URL)));
	try {
		await Effect.runPromise(
			withStore(async (s3, Bucket) => {
				for (const Key of noted) {
					await s3.send(new DeleteObjectCommand({ Bucket, Key }));
				}
			}),
		);
	} finally {
		await end();
	}
}, 60_000);
