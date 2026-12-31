import { PutObjectCommand } from "@aws-sdk/client-s3";
import { type FileRef, gateway, refuse } from "@psytogen/flow";
import { refuseAndTell } from "@psytogen/runtime";
import { Effect } from "effect";
import { FILE_TYPES, MAX_FILE_BYTES, NONE } from "../../Journal/limits.ts";
import {
	fileKey,
	isPersonId,
	mediaTypeOf,
	overOf,
	sha256Of,
	unavailable,
	withStore,
} from "../objects.ts";

export const put = gateway(
	(person: string, bytes: Uint8Array) =>
		Effect.gen(function* () {
			if (!isPersonId(person)) {
				return yield* refuse(
					"a file is kept under a person's id, and this is none a key may hold",
					"keep it under the id of a person signed in",
					"invalid",
				);
			}
			const most: number | typeof NONE = MAX_FILE_BYTES;
			if (most !== NONE && bytes.length > most) {
				return yield* refuseAndTell(
					overOf(most),
					`the file is ${bytes.length} bytes, over the most one may be, ${most} bytes`,
					"send a smaller file",
					"invalid",
				);
			}
			const mediaType = mediaTypeOf(bytes);
			if (mediaType === undefined) {
				return yield* refuse(
					`the file is none of the kinds kept, ${FILE_TYPES.join(", ")}, read from its first bytes`,
					"send a file of one of them",
					"invalid",
				);
			}
			const sha256 = sha256Of(bytes);
			yield* withStore((s3, bucket) =>
				s3.send(
					new PutObjectCommand({
						Bucket: bucket,
						Key: fileKey(person, sha256),
						Body: bytes,
						ContentLength: bytes.length,
						ContentType: mediaType,
					}),
				),
			).pipe(Effect.mapError(unavailable));
			const kept: FileRef = { sha256, mediaType, size: bytes.length };
			return kept;
		}),
	{ sends: false, reaches: "object storage" },
);
