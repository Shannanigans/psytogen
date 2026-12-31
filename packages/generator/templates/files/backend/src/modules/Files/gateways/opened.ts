import type { Readable } from "node:stream";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { gateway, type Refusal } from "@psytogen/flow";
import { type Download, download } from "@psytogen/runtime";
import { Effect } from "effect";
import { FILE_TYPES } from "../../Journal/limits.ts";
import {
	fileKey,
	isFileHash,
	isMissing,
	isPersonId,
	unavailable,
	withOpenStore,
} from "../objects.ts";

export const opened = gateway(
	(
		person: string,
		sha256: string,
	): Effect.Effect<Download | undefined, Refusal> =>
		!isPersonId(person) || !isFileHash(sha256)
			? Effect.succeed(undefined)
			: withOpenStore(async (s3, bucket) => {
					try {
						const got = await s3.send(
							new GetObjectCommand({
								Bucket: bucket,
								Key: fileKey(person, sha256),
							}),
						);
						if (got.Body === undefined || got.ContentLength === undefined) {
							throw new Error("the store answered no body");
						}
						const body = got.Body as Readable;
						body.once("close", () => s3.destroy());
						const type =
							FILE_TYPES.find((each) => each === got.ContentType) ??
							"application/octet-stream";
						const ending = /\/([a-z0-9]+)$/.exec(type)?.[1];
						return download(body, {
							type,
							size: got.ContentLength,
							name: ending === undefined ? sha256 : `${sha256}.${ending}`,
						});
					} catch (error) {
						s3.destroy();
						if (isMissing(error)) return undefined;
						throw error;
					}
				}).pipe(Effect.mapError(unavailable)),
	{ sends: false, reaches: "object storage" },
);
