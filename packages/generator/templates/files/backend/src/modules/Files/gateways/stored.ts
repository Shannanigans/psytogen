import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { type FileRef, gateway, type Refusal } from "@psytogen/flow";
import { Effect } from "effect";
import {
	fileKey,
	isFileHash,
	isMissing,
	isPersonId,
	unavailable,
	withStore,
} from "../objects.ts";

export const stored = gateway(
	(person: string, file: FileRef): Effect.Effect<boolean, Refusal> =>
		!isPersonId(person) || !isFileHash(file.sha256)
			? Effect.succeed(false)
			: withStore(async (s3, bucket) => {
					try {
						const head = await s3.send(
							new HeadObjectCommand({
								Bucket: bucket,
								Key: fileKey(person, file.sha256),
							}),
						);
						return (
							head.ContentLength === file.size &&
							head.ContentType === file.mediaType
						);
					} catch (error) {
						if (isMissing(error)) return false;
						throw error;
					}
				}).pipe(Effect.mapError(unavailable)),
	{ sends: false, reaches: "object storage" },
);
