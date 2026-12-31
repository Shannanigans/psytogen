import {
	DeleteObjectsCommand,
	ListObjectsV2Command,
	PutObjectCommand,
} from "@aws-sdk/client-s3";
import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { erasedKey, filesOf, isPersonId, withStore } from "../objects.ts";

export const erase = gateway(
	(person: string, page?: number) =>
		isPersonId(person)
			? withStore(async (s3, bucket): Promise<number | string> => {
					let erased = 0;
					let cursor: string | undefined;
					do {
						const listed = await s3.send(
							new ListObjectsV2Command({
								Bucket: bucket,
								Prefix: filesOf(person),
								MaxKeys: page ?? 1000,
								ContinuationToken: cursor,
							}),
						);
						const keys = (listed.Contents ?? []).flatMap((object) =>
							object.Key === undefined ? [] : [object.Key],
						);
						for (const key of keys) {
							await s3.send(
								new PutObjectCommand({
									Bucket: bucket,
									Key: erasedKey(person, key.slice(filesOf(person).length)),
									Body: new Uint8Array(),
								}),
							);
						}
						if (keys.length > 0) {
							const deleted = await s3.send(
								new DeleteObjectsCommand({
									Bucket: bucket,
									Delete: {
										Objects: keys.map((Key) => ({ Key })),
										Quiet: true,
									},
								}),
							);
							const left = deleted.Errors?.length ?? 0;
							if (left > 0) {
								return `${left} of ${keys.length} files were not deleted; erase again to finish`;
							}
						}
						erased += keys.length;
						cursor = listed.IsTruncated
							? listed.NextContinuationToken
							: undefined;
					} while (cursor !== undefined);
					return erased;
				}).pipe(
					Effect.flatMap((done) =>
						typeof done === "string" ? Effect.fail(done) : Effect.succeed(done),
					),
				)
			: Effect.fail(
					"erase takes a person's id, and this is none a key may hold",
				),
	{ sends: false, reaches: "object storage" },
);
