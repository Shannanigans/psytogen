import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { type FileRead, gateway, type SentFile } from "@psytogen/flow";
import { Effect } from "effect";
import { MAX_FILE_BYTES, NONE } from "../../Journal/limits.ts";
import {
	bytesOf,
	erasedKey,
	fileKey,
	isFileHash,
	isMissing,
	personOf,
	withStore,
} from "../objects.ts";

export const read = gateway(
	(file: SentFile) =>
		Effect.gen(function* () {
			const person = personOf(file.by);
			if (person === undefined) {
				return yield* Effect.fail(
					"only a person's files are kept, and this one names no person's id a key may hold",
				);
			}
			if (!isFileHash(file.sha256)) {
				return yield* Effect.fail(
					"its hash is no SHA-256 in lowercase hex, and no key holds it",
				);
			}
			const most: number | typeof NONE = MAX_FILE_BYTES;
			if (most !== NONE && file.size > most) {
				return yield* Effect.fail(
					`its message names ${file.size} bytes, over the most a file may be, ${most} bytes`,
				);
			}
			const found = yield* withStore(
				async (s3, bucket): Promise<FileRead | string> => {
					try {
						const got = await s3.send(
							new GetObjectCommand({
								Bucket: bucket,
								Key: fileKey(person, file.sha256),
							}),
						);
						const body = got.Body as unknown as
							| (AsyncIterable<Uint8Array> & { destroy?: () => void })
							| undefined;
						if (got.ContentLength !== file.size || body === undefined) {
							body?.destroy?.();
							return `object storage holds ${got.ContentLength ?? "an unstated count of"} bytes for it, not the ${file.size} its message names`;
						}
						const bytes = await bytesOf(body, file.size);
						return bytes === undefined
							? `object storage sent other than the ${file.size} bytes it stated and its message names`
							: { state: "present", bytes };
					} catch (error) {
						if (!isMissing(error)) throw error;
					}
					try {
						await s3.send(
							new HeadObjectCommand({
								Bucket: bucket,
								Key: erasedKey(person, file.sha256),
							}),
						);
						return { state: "erased" };
					} catch (error) {
						if (!isMissing(error)) throw error;
						return "it is not in object storage and was never erased";
					}
				},
			);
			return typeof found === "string" ? yield* Effect.fail(found) : found;
		}),
	{ sends: false, reaches: "object storage" },
);
