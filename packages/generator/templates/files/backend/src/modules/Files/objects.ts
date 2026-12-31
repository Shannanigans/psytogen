import { createHash } from "node:crypto";
import { S3Client } from "@aws-sdk/client-s3";
import { type Refusal, userOf } from "@psytogen/flow";
import { tellLog } from "@psytogen/runtime";
import { Effect, Redacted } from "effect";
import {
	environment,
	readConfig,
	S3_ACCESS_KEY_ID,
	S3_BUCKET,
	S3_ENDPOINT,
	S3_REGION,
	S3_SECRET_ACCESS_KEY,
} from "../../providers/env/env.ts";
import { FILE_TYPES } from "../Journal/limits.ts";

export type FileType = (typeof FILE_TYPES)[number];

const PERSON_ID = /^[A-Za-z0-9_-]{1,128}$/;

export const isPersonId = (id: string): boolean => PERSON_ID.test(id);

export const personOf = (party: unknown): string | undefined => {
	const id = userOf(party);
	return id !== undefined && isPersonId(id) ? id : undefined;
};

const SHA256 = /^[0-9a-f]{64}$/;

export const isFileHash = (sha256: string): boolean => SHA256.test(sha256);

export const fileKey = (person: string, sha256: string): string =>
	`people/${person}/${sha256}`;

export const filesOf = (person: string): string => `people/${person}/`;

/** The mark an erasure leaves of a file: the hash names neither the person nor the file, so no one's marks can be listed. */
export const erasedKey = (person: string, sha256: string): string =>
	`erased/${createHash("sha256").update(`${person}/${sha256}`).digest("hex")}`;

export const sha256Of = (bytes: Uint8Array): string =>
	createHash("sha256").update(bytes).digest("hex");

const startsWith = (bytes: Uint8Array, at: number, ...expected: number[]) =>
	expected.every((byte, i) => bytes[at + i] === byte);

const SIGNATURES: {
	readonly [T in FileType]: (bytes: Uint8Array) => boolean;
} = {
	"image/png": (bytes) =>
		startsWith(bytes, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
	"image/jpeg": (bytes) => startsWith(bytes, 0, 0xff, 0xd8, 0xff),
	"image/webp": (bytes) =>
		startsWith(bytes, 0, 0x52, 0x49, 0x46, 0x46) &&
		startsWith(bytes, 8, 0x57, 0x45, 0x42, 0x50),
	"application/pdf": (bytes) =>
		startsWith(bytes, 0, 0x25, 0x50, 0x44, 0x46, 0x2d),
};

export const mediaTypeOf = (bytes: Uint8Array): FileType | undefined =>
	FILE_TYPES.find((type) => SIGNATURES[type](bytes));

export function objectStore() {
	const store = {
		endpoint: readConfig(S3_ENDPOINT),
		region: readConfig(S3_REGION),
		bucket: readConfig(S3_BUCKET),
		accessKeyId: readConfig(S3_ACCESS_KEY_ID),
		secretAccessKey: readConfig(S3_SECRET_ACCESS_KEY),
	};
	if (environment() === "production") {
		const development =
			store.accessKeyId === "GK000000000000000000000001"
				? "S3_ACCESS_KEY_ID"
				: Redacted.value(store.secretAccessKey) ===
						"0000000000000000000000000000000000000000000000000000000000000001"
					? "S3_SECRET_ACCESS_KEY"
					: undefined;
		if (development !== undefined) {
			throw new Error(
				`${development} is the development one compose's storage starts with; next: set the store's own key and secret in the host's environment`,
			);
		}
	}
	return store;
}

export const overOf = (most: number): string =>
	`a file is over the most one may be, ${most} bytes; next: raise the cap if people need more: as generated, MAX_FILE_BYTES in backend/src/modules/Journal/limits.ts, or the server's bodyLimit where that is NONE`;

export const unavailable = (reason: string): Refusal => {
	tellLog(reason);
	return {
		reason: "files cannot be reached just now",
		next: "try again later",
		kind: "unavailable",
	};
};

const failure = (error: unknown): string => {
	const { name, code, $metadata } = (error ?? {}) as {
		name?: unknown;
		code?: unknown;
		$metadata?: { httpStatusCode?: unknown };
	};
	const status = $metadata?.httpStatusCode;
	const said = typeof name === "string" ? name : "an error";
	if (typeof status === "number") {
		return `object storage answered ${said} (${status})`;
	}
	return typeof code === "string"
		? `object storage could not be reached: ${code}`
		: `object storage failed: ${said}`;
};

export const bytesOf = async (
	body: AsyncIterable<Uint8Array>,
	size: number,
): Promise<Uint8Array | undefined> => {
	const chunks: Uint8Array[] = [];
	let held = 0;
	for await (const chunk of body) {
		held += chunk.length;
		if (held > size) return undefined;
		chunks.push(chunk);
	}
	if (held !== size) return undefined;
	const bytes = new Uint8Array(size);
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.length;
	}
	return bytes;
};

export const isMissing = (error: unknown): boolean => {
	const { name } = (error ?? {}) as { name?: unknown };
	return name === "NoSuchKey" || name === "NotFound";
};

/** A failure's words name the store's answer or the setting unread, never a setting's value. */
export const withOpenStore = <A>(
	use: (s3: S3Client, bucket: string) => Promise<A>,
): Effect.Effect<A, string> =>
	Effect.try({
		try: objectStore,
		catch: (error) => (error instanceof Error ? error.message : String(error)),
	}).pipe(
		Effect.flatMap((store) =>
			Effect.tryPromise({
				try: () =>
					use(
						new S3Client({
							endpoint: store.endpoint,
							region: store.region,
							forcePathStyle: true,
							credentials: {
								accessKeyId: store.accessKeyId,
								secretAccessKey: Redacted.value(store.secretAccessKey),
							},
						}),
						store.bucket,
					),
				catch: failure,
			}),
		),
	);

export const withStore = <A>(
	use: (s3: S3Client, bucket: string) => Promise<A>,
): Effect.Effect<A, string> =>
	withOpenStore(async (s3, bucket) => {
		try {
			return await use(s3, bucket);
		} finally {
			s3.destroy();
		}
	});
