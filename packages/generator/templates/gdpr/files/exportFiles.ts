import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { gateway } from "@psytogen/flow";
import type { HeldAsked, HeldPage } from "@psytogen/runtime";
import { Effect } from "effect";
import { BETTER_AUTH_URL, readConfig } from "../../../providers/env/env.ts";
import { FILES_PATH } from "../bytes.ts";
import { filesOf, isPersonId, unavailable, withStore } from "../objects.ts";

const linkTo = (id: string): string =>
	new URL(`${FILES_PATH}/${id}`, readConfig(BETTER_AUTH_URL)).href;

/** The address a person opens a file at is the origin configured, never one a request names. */
export const exportFiles = gateway(
	(person: string, { after, limit, own }: HeldAsked) =>
		isPersonId(person)
			? withStore(async (s3, bucket): Promise<HeldPage> => {
					const under = filesOf(person);
					const listed = await s3.send(
						new ListObjectsV2Command({
							Bucket: bucket,
							Prefix: under,
							MaxKeys: limit,
							StartAfter: after === undefined ? undefined : `${under}${after}`,
						}),
					);
					const items = (listed.Contents ?? []).flatMap(
						({ Key, Size, LastModified }) => {
							if (Key === undefined) return [];
							const id = Key.slice(under.length);
							return [
								{
									id,
									...(LastModified === undefined
										? {}
										: { at: LastModified.toISOString() }),
									data: {
										size: Size,
										...(own ? { link: linkTo(id) } : {}),
									},
								},
							];
						},
					);
					const last = items.at(-1);
					return {
						items,
						...(listed.IsTruncated && last ? { next: last.id } : {}),
					};
				}).pipe(Effect.mapError(unavailable))
			: Effect.succeed<HeldPage>({ items: [] }),
	{ sends: false, reaches: "object storage" },
);
