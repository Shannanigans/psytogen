import {
	AbortMultipartUploadCommand,
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	DeleteObjectCommand,
	GetObjectCommand,
	ListMultipartUploadsCommand,
	ListObjectsV2Command,
	type S3Client,
	UploadPartCommand,
} from "@aws-sdk/client-s3";
import { adapter } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import {
	BACKUP_KEY,
	BACKUP_KEY_BEFORE,
	DATABASE_URL,
	readConfig,
} from "../../../../../providers/env/env.ts";
import { besideOf } from "../../../beside.ts";
import { type Backup, backupPort, type Copy } from "../../../ports/backup.ts";
import { linesOf, load } from "../../../rows.ts";
import { BackupError } from "../../../said.ts";
import { opens, seal, unseal } from "../../../sealed.ts";
import { onStore, openingKeys, sealingKey } from "../../../stored.ts";

const PREFIX = "backups/";
const PAGE = 100;

/** The store takes no part but the last below 5 MiB, and 10,000 at most. */
const PART = 16 * 1024 * 1024;

const LEFT_OVER = 24 * 3_600_000;

const compact = (at: Date) => at.toISOString().replace(/[-:]|\.\d+/g, "");

const instant = (text = "") => {
	const at = new Date(
		text.replace(
			/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
			"$1-$2-$3T$4:$5:$6.000Z",
		),
	);
	return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
};

const ID = /^(\d{8}T\d{6}Z)-(\d{8}T\d{6}Z)$/;

const copyOf = (id: string, bytes: number): Copy | undefined => {
	const [, taken, kept] = ID.exec(id) ?? [];
	const takenAt = instant(taken);
	const until = instant(kept);
	return takenAt === undefined || until === undefined
		? undefined
		: { id, takenAt, until, bytes };
};

async function* partsOf(bytes: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
	let held: Buffer[] = [];
	let size = 0;
	for await (const each of bytes) {
		held.push(each);
		size += each.length;
		if (size < PART) continue;
		yield Buffer.concat(held);
		held = [];
		size = 0;
	}
	if (size > 0) yield Buffer.concat(held);
}

async function keep(
	s3: S3Client,
	at: { readonly Bucket: string; readonly Key: string },
	bytes: AsyncIterable<Buffer>,
): Promise<number> {
	const { UploadId } = await s3.send(new CreateMultipartUploadCommand(at));
	try {
		const Parts: { ETag: string | undefined; PartNumber: number }[] = [];
		let size = 0;
		for await (const Body of partsOf(bytes)) {
			const PartNumber = Parts.length + 1;
			const { ETag } = await s3.send(
				new UploadPartCommand({ ...at, UploadId, PartNumber, Body }),
			);
			Parts.push({ ETag, PartNumber });
			size += Body.length;
		}
		await s3.send(
			new CompleteMultipartUploadCommand({
				...at,
				UploadId,
				MultipartUpload: { Parts },
			}),
		);
		return size;
	} catch (error) {
		await s3
			.send(new AbortMultipartUploadCommand({ ...at, UploadId }))
			.catch(() => {});
		throw error;
	}
}

async function pageAfter(s3: S3Client, bucket: string, after?: string) {
	const page = await s3.send(
		new ListObjectsV2Command({
			Bucket: bucket,
			Prefix: PREFIX,
			MaxKeys: PAGE,
			...(after === undefined ? {} : { StartAfter: `${PREFIX}${after}` }),
		}),
	);
	const kept = page.Contents ?? [];
	const last = kept.at(-1)?.Key?.slice(PREFIX.length);
	return {
		copies: kept.flatMap(
			({ Key = "", Size = 0 }) => copyOf(Key.slice(PREFIX.length), Size) ?? [],
		),
		...(page.IsTruncated === true && last !== undefined ? { next: last } : {}),
	};
}

const bytesOf = async (s3: S3Client, bucket: string, id: string) => {
	const { Body } = await s3.send(
		new GetObjectCommand({ Bucket: bucket, Key: `${PREFIX}${id}` }),
	);
	return Body as unknown as AsyncIterable<Uint8Array>;
};

export const store = adapter(
	backupPort,
	"store",
	(): Backup => ({
		ready: () =>
			Effect.sync(() => void openingKeys(BACKUP_KEY, BACKUP_KEY_BEFORE)),
		take: (until) =>
			onStore("no copy of the database was taken", async (s3, bucket) => {
				const id = `${compact(new Date())}-${compact(until)}`;
				const bytes = await keep(
					s3,
					{ Bucket: bucket, Key: `${PREFIX}${id}` },
					seal(
						sealingKey(BACKUP_KEY),
						id,
						linesOf(Redacted.value(readConfig(DATABASE_URL))),
					),
				);
				return copyOf(id, bytes) as Copy;
			}),
		list: (after) =>
			onStore("the copies are not listed", (s3, bucket) =>
				pageAfter(s3, bucket, after),
			),
		opens: (id) =>
			onStore("whether the copy opens is not known", async (s3, bucket) =>
				opens(
					openingKeys(BACKUP_KEY, BACKUP_KEY_BEFORE),
					id,
					await bytesOf(s3, bucket, id),
				),
			),
		restore: (id) =>
			onStore("the copy was not restored", async (s3, bucket) => {
				const takenAt = copyOf(id, 0)?.takenAt;
				if (takenAt === undefined) throw new BackupError("no copy has that id");
				const keys = openingKeys(BACKUP_KEY, BACKUP_KEY_BEFORE);
				const bytes = await bytesOf(s3, bucket, id);
				const beside = await besideOf(readConfig(DATABASE_URL), async (url) => {
					const plain = await load(url, unseal(keys, id, bytes));
					if (plain.length > 0) {
						console.error(
							`backup: no migration makes ${plain.join(", ")} as the copy has them: restored with their rows, and no key, index or default`,
						);
					}
				});
				return { beside, takenAt };
			}),
		removePast: (now) =>
			onStore(
				"the copies past their time were not removed",
				async (s3, bucket) => {
					let removed = 0;
					let after: string | undefined;
					do {
						const page = await pageAfter(s3, bucket, after);
						for (const { id, until } of page.copies) {
							if (new Date(until) >= now) continue;
							await s3.send(
								new DeleteObjectCommand({
									Bucket: bucket,
									Key: `${PREFIX}${id}`,
								}),
							);
							removed += 1;
						}
						after = page.next;
					} while (after !== undefined);
					const { Uploads = [] } = await s3.send(
						new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: PREFIX }),
					);
					for (const { Key, UploadId, Initiated } of Uploads) {
						if (now.getTime() - (Initiated?.getTime() ?? 0) < LEFT_OVER)
							continue;
						await s3.send(
							new AbortMultipartUploadCommand({
								Bucket: bucket,
								Key,
								UploadId,
							}),
						);
					}
					return removed;
				},
			),
	}),
);
