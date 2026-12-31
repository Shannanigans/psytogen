import type { S3Client } from "@aws-sdk/client-s3";
import type { Refusal } from "@psytogen/flow";
import { type Config, Effect, Option, Redacted } from "effect";
import {
	type BACKUP_KEY,
	type BACKUP_KEY_BEFORE,
	environment,
	readConfig,
} from "../../providers/env/env.ts";
import { withStore } from "../Files/objects.ts";
import { backupFailed } from "./ports/backup.ts";
import { BackupError, said } from "./said.ts";

const SHORTEST_KEY = 32;
export const DEVELOPMENT_KEY = "a-development-backup-key-no-secret";

const wrongWith = (key: Redacted.Redacted<string>): string | undefined => {
	const given = Redacted.value(key);
	return given.length < SHORTEST_KEY
		? `is shorter than ${SHORTEST_KEY} characters`
		: environment() === "production" && given === DEVELOPMENT_KEY
			? "is the development one"
			: undefined;
};

const read = <A>(setting: Config.Config<A>): A => {
	try {
		return readConfig(setting);
	} catch (error) {
		throw new BackupError((error as Error).message);
	}
};

export const sealingKey = (
	setting: typeof BACKUP_KEY,
): Redacted.Redacted<string> => {
	const key = read(setting);
	const wrong = wrongWith(key);
	if (wrong === undefined) return key;
	throw new BackupError(
		`BACKUP_KEY ${wrong}; next: set one of your own, as openssl rand -base64 32 prints, in the host's environment, and keep it where you keep passwords: no copy opens without it`,
	);
};

export const openingKeys = (
	setting: typeof BACKUP_KEY,
	before: typeof BACKUP_KEY_BEFORE,
): readonly Redacted.Redacted<string>[] => {
	const keys = [sealingKey(setting), ...Option.toArray(read(before))];
	const wrong = keys.map(wrongWith).find((each) => each !== undefined);
	if (wrong === undefined) return keys;
	throw new BackupError(
		`BACKUP_KEY_BEFORE ${wrong}; next: give it the key BACKUP_KEY had before, or take it out`,
	);
};

export const onStore = <A>(
	what: string,
	use: (s3: S3Client, bucket: string) => Promise<A>,
): Effect.Effect<A, Refusal> =>
	withStore(async (s3, bucket) => {
		try {
			return { answer: await use(s3, bucket) };
		} catch (error) {
			const { $metadata } = (error ?? {}) as { $metadata?: unknown };
			if ($metadata !== undefined) throw error;
			return { why: said(error) };
		}
	}).pipe(
		Effect.catch((why) => Effect.succeed({ why })),
		Effect.flatMap((done) =>
			"why" in done
				? backupFailed(what, done.why)
				: Effect.succeed(done.answer),
		),
	);
