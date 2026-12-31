import { createHmac } from "node:crypto";
import {
	DeleteObjectCommand,
	GetObjectCommand,
	ListObjectsV2Command,
	NoSuchKey,
	PutObjectCommand,
	type S3Client,
} from "@aws-sdk/client-s3";
import { gateway, refuse } from "@psytogen/flow";
import type { HeldPage } from "@psytogen/runtime";
import { Effect, Redacted } from "effect";
import { BACKUP_KEY, BACKUP_KEY_BEFORE } from "../../../providers/env/env.ts";
import { isPersonId } from "../../Files/objects.ts";
import {
	erasureOf,
	isOfRequest,
	laterOf,
	linesOf,
	type Note,
	noteOf,
	REQUEST_NOTED,
	type RequestNote,
	waitingOf,
} from "../note.ts";
import type { Copy } from "../ports/backup.ts";
import { BackupError } from "../said.ts";
import { daysAfter, KEPT_DAYS } from "../schedule.ts";
import { seal, unseal } from "../sealed.ts";
import { onStore, openingKeys, sealingKey } from "../stored.ts";

const PREFIX = "remembered/";

const MARGIN = 24 * 3_600_000;

const AT_ONCE = 16;

/** A name that says whose it is to nobody without the key: one for each state of each request, so that no note, landing late, is written over a later one. */
const nameOf = (note: Note) =>
	createHmac("sha256", Redacted.value(sealingKey(BACKUP_KEY)))
		.update(
			[
				"remembered",
				note.person,
				...(isOfRequest(note) ? [note.state, note.askedAt] : []),
			].join(" "),
		)
		.digest("hex");

const keep = (what: string, note: Note, inPlaceOf: readonly Note[] = []) =>
	onStore(what, async (s3, Bucket) => {
		const name = nameOf(note);
		const sealed: Buffer[] = [];
		const lines = (async function* () {
			yield* linesOf(note);
		})();
		for await (const piece of seal(sealingKey(BACKUP_KEY), name, lines)) {
			sealed.push(piece);
		}
		await s3.send(
			new PutObjectCommand({
				Bucket,
				Key: `${PREFIX}${name}`,
				Body: Buffer.concat(sealed),
			}),
		);
		for (const before of inPlaceOf) {
			const Key = `${PREFIX}${nameOf(before)}`;
			await s3
				.send(new DeleteObjectCommand({ Bucket, Key }))
				.catch(() => undefined);
		}
	});

export const rememberErased = gateway(
	(person: string, { again }: { readonly again?: boolean | undefined }) =>
		again === true
			? Effect.succeed(undefined)
			: keep("an erasure was not remembered", erasureOf(person)).pipe(
					Effect.as(undefined),
					Effect.catch(({ reason }) => Effect.succeed(reason)),
				),
	{ sends: false, reaches: "object storage" },
);

const NOT_REMEMBERED = {
	asked: {
		reason:
			"your request to be erased is filed, but could not be noted where a restored copy of the database would find it",
		next: "ask again later, which notes it and changes nothing else",
	},
	cancelled: {
		reason:
			"your request to be erased is not called off, since that could not be noted where a restored copy of the database would find it",
		next: "call it off again in a moment",
	},
} as const;

export const rememberRequest = gateway(
	(
		note: RequestNote,
		{ after = note.askedAt }: { readonly after?: string | undefined } = {},
	) =>
		keep(
			"a request to be erased was not remembered",
			note,
			after === note.askedAt
				? []
				: REQUEST_NOTED.map((state) => ({
						...note,
						state,
						askedAt: after,
					})),
		).pipe(
			Effect.catch(() => {
				const { reason, next } = NOT_REMEMBERED[note.state];
				return refuse(reason, next, "unavailable");
			}),
		),
	{ sends: false, reaches: "object storage" },
);

export const rememberWaiting = gateway(
	(requests: readonly Omit<RequestNote, "state">[]) =>
		Effect.forEach(
			requests,
			(request) =>
				keep("a request to be erased was not remembered", waitingOf(request)),
			{ concurrency: AT_ONCE, discard: true },
		).pipe(
			Effect.as(true),
			Effect.catch(() => Effect.succeed(false)),
		),
	{ sends: false, reaches: "object storage" },
);

export const exportRemembered = gateway(
	(): Effect.Effect<HeldPage> => Effect.succeed({ items: [] }),
	{ sends: false, reaches: "object storage" },
);

type Entry = { readonly name: string; readonly at: number };

async function* entriesOf(s3: S3Client, Bucket: string) {
	let ContinuationToken: string | undefined;
	do {
		const page = await s3.send(
			new ListObjectsV2Command({ Bucket, Prefix: PREFIX, ContinuationToken }),
		);
		yield (page.Contents ?? []).map(
			({ Key = "", LastModified }): Entry => ({
				name: Key.slice(PREFIX.length),
				at: LastModified?.getTime() ?? Number.POSITIVE_INFINITY,
			}),
		);
		ContinuationToken = page.NextContinuationToken;
	} while (ContinuationToken !== undefined);
}

async function noteIn(s3: S3Client, Bucket: string, name: string) {
	const got = await s3
		.send(new GetObjectCommand({ Bucket, Key: `${PREFIX}${name}` }))
		.catch((error: unknown) => {
			if (error instanceof NoSuchKey) return undefined;
			throw error;
		});
	if (got === undefined) return undefined;
	const lines: string[] = [];
	try {
		const bytes = got.Body as unknown as AsyncIterable<Uint8Array>;
		const keys = openingKeys(BACKUP_KEY, BACKUP_KEY_BEFORE);
		for await (const line of unseal(keys, name, bytes)) lines.push(line);
	} catch (error) {
		if (!(error instanceof BackupError)) throw error;
	}
	const note = noteOf(lines);
	if (note !== undefined && isPersonId(note.person)) return note;
	throw new BackupError(
		`${PREFIX}${name} in the file store does not open: it is damaged, or neither BACKUP_KEY nor BACKUP_KEY_BEFORE holds the key it was sealed by`,
	);
}

export const notesSince = gateway(
	(since: Date) =>
		onStore(
			"who was erased, or asked to be, is not known",
			async (s3, bucket) => {
				const latest = new Map<string, Note>();
				for await (const page of entriesOf(s3, bucket)) {
					const recent = page.filter(({ at }) => !(at < since.getTime()));
					for (let from = 0; from < recent.length; from += AT_ONCE) {
						const read = recent
							.slice(from, from + AT_ONCE)
							.map(({ name }) => noteIn(s3, bucket, name));
						for (const note of await Promise.all(read)) {
							if (note === undefined) continue;
							const held = latest.get(note.person) ?? note;
							latest.set(note.person, laterOf(held, note));
						}
					}
				}
				return [...latest.values()];
			},
		),
	{ sends: false, reaches: "object storage" },
);

export const forgetNotes = gateway(
	(copies: readonly Copy[], now: Date) =>
		onStore("notes past their time were not removed", async (s3, Bucket) => {
			const first = Math.min(
				daysAfter(-KEPT_DAYS, now).getTime(),
				...copies.map(({ takenAt }) => Date.parse(takenAt)),
			);
			for await (const page of entriesOf(s3, Bucket)) {
				for (const { name, at } of page) {
					if (!(at < first - MARGIN)) continue;
					await s3.send(
						new DeleteObjectCommand({ Bucket, Key: `${PREFIX}${name}` }),
					);
				}
			}
		}).pipe(Effect.ignore),
	{ sends: false, reaches: "object storage" },
);
