import {
	createCipheriv,
	createDecipheriv,
	hkdfSync,
	randomBytes,
} from "node:crypto";
import { pipeline, Readable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { createGunzip, createGzip } from "node:zlib";
import { Redacted } from "effect";
import { BackupError } from "./said.ts";

const MARK = Buffer.from("PSYBAK1\n");
const SALT = 32;
const PIECE = 1024 * 1024;
const TAG = 16;
const HEAD = 5;

const NOT_OPENED =
	"the copy is not opened: it is damaged, or neither BACKUP_KEY nor BACKUP_KEY_BEFORE holds the key it was sealed by";

const keyOf = (secret: Redacted.Redacted<string>, id: string, salt: Buffer) =>
	Buffer.from(
		hkdfSync("sha256", Redacted.value(secret), salt, `backup ${id}`, 32),
	);

const nonceOf = (at: number, last: boolean) => {
	const nonce = Buffer.alloc(12);
	nonce.writeUIntBE(at, 5, 6);
	nonce.writeUInt8(last ? 1 : 0, 11);
	return nonce;
};

const through = (source: Readable, into: ReturnType<typeof createGzip>) =>
	pipeline(source, into, () => {});

export async function* seal(
	secret: Redacted.Redacted<string>,
	id: string,
	lines: AsyncIterable<string>,
): AsyncGenerator<Buffer> {
	const salt = randomBytes(SALT);
	const key = keyOf(secret, id, salt);
	const sealed = (at: number, last: boolean, piece: Buffer) => {
		const cipher = createCipheriv("aes-256-gcm", key, nonceOf(at, last));
		const head = Buffer.alloc(HEAD);
		head.writeUInt8(last ? 1 : 0, 0);
		head.writeUInt32BE(piece.length, 1);
		return Buffer.concat([
			head,
			cipher.update(piece),
			cipher.final(),
			cipher.getAuthTag(),
		]);
	};
	yield Buffer.concat([MARK, salt]);
	const packed = through(
		Readable.from(
			(async function* () {
				for await (const line of lines) yield `${line}\n`;
			})(),
		),
		createGzip(),
	);
	let held = Buffer.alloc(0);
	let at = 0;
	for await (const bytes of packed) {
		held = Buffer.concat([held, bytes]);
		while (held.length > PIECE) {
			yield sealed(at++, false, held.subarray(0, PIECE));
			held = held.subarray(PIECE);
		}
	}
	yield sealed(at, true, held);
}

const openedBy = (keys: readonly Buffer[], nonce: Buffer, sealed: Buffer) => {
	for (const key of keys) {
		const cipher = createDecipheriv("aes-256-gcm", key, nonce);
		cipher.setAuthTag(sealed.subarray(-TAG));
		try {
			const piece = cipher.update(sealed.subarray(0, -TAG));
			return { key, piece: Buffer.concat([piece, cipher.final()]) };
		} catch {}
	}
	throw new BackupError(NOT_OPENED);
};

async function* pieces(
	secrets: readonly Redacted.Redacted<string>[],
	id: string,
	bytes: AsyncIterable<Uint8Array>,
): AsyncGenerator<Buffer> {
	let held = Buffer.alloc(0);
	let keys: readonly Buffer[] | undefined;
	let at = 0;
	let ended = false;
	for await (const more of bytes) {
		held = Buffer.concat([held, more]);
		if (keys === undefined) {
			if (held.length < MARK.length + SALT) continue;
			if (!held.subarray(0, MARK.length).equals(MARK)) {
				throw new BackupError(NOT_OPENED);
			}
			const salt = held.subarray(MARK.length, MARK.length + SALT);
			keys = secrets.map((secret) => keyOf(secret, id, salt));
			held = held.subarray(MARK.length + SALT);
		}
		while (held.length >= HEAD) {
			const size = held.readUInt32BE(1);
			const whole = HEAD + size + TAG;
			if (ended || size > PIECE) throw new BackupError(NOT_OPENED);
			if (held.length < whole) break;
			const last = held.readUInt8(0) === 1;
			const opened = openedBy(
				keys,
				nonceOf(at++, last),
				held.subarray(HEAD, whole),
			);
			keys = [opened.key];
			held = held.subarray(whole);
			ended = last;
			yield opened.piece;
		}
	}
	if (!ended || held.length > 0) throw new BackupError(NOT_OPENED);
}

export async function opens(
	secrets: readonly Redacted.Redacted<string>[],
	id: string,
	bytes: AsyncIterable<Uint8Array>,
): Promise<boolean> {
	const read = pieces(secrets, id, bytes);
	try {
		return (await read.next()).done !== true;
	} catch (error) {
		if (error instanceof BackupError) return false;
		throw error;
	} finally {
		await read.return(undefined);
	}
}

export async function* unseal(
	secrets: readonly Redacted.Redacted<string>[],
	id: string,
	bytes: AsyncIterable<Uint8Array>,
): AsyncGenerator<string> {
	const opened = through(
		Readable.from(pieces(secrets, id, bytes)),
		createGunzip(),
	);
	const text = new StringDecoder("utf8");
	let begun: string[] = [];
	for await (const bytes of opened) {
		const [first = "", ...rest] = text.write(bytes as Buffer).split("\n");
		begun.push(first);
		for (const next of rest) {
			yield begun.join("");
			begun = [next];
		}
	}
}
