import { randomBytes } from "node:crypto";
import { Redacted } from "effect";
import { expect, test } from "vitest";
import { seal, unseal } from "./sealed.ts";

const KEY = Redacted.make("an-obviously-fake-key-of-32-characters");
const OTHER = Redacted.make("another-fake-key-of-32-characters!");
const LINES = [
	"first",
	"\u2028 \\n é",
	"",
	randomBytes(3_000_000).toString("hex"),
];

const gathered = async <A>(from: AsyncIterable<A>) => {
	const all: A[] = [];
	for await (const each of from) all.push(each);
	return all;
};

async function* of<A>(...all: A[]) {
	yield* all;
}

const opened = (pieces: Buffer[], id = "a", keys = [OTHER, KEY]) =>
	gathered(unseal(keys, id, of(...pieces)));

test("what is sealed opens as it was by whichever key given sealed it, and holds none of it in the clear", async () => {
	const pieces = await gathered(seal(KEY, "a", of(...LINES)));
	expect(pieces.length).toBeGreaterThan(3);
	expect(await opened(pieces)).toEqual(LINES);
	expect(Buffer.concat(pieces).includes("first")).toBe(false);
});

test("one cut short, reordered, changed, under another id or another key does not open", async () => {
	const pieces = await gathered(seal(KEY, "a", of(...LINES)));
	const [head, one, two, ...rest] = pieces as [Buffer, Buffer, Buffer];
	const changed = Buffer.from(one);
	changed.writeUInt8(changed.readUInt8(9) ^ 1, 9);
	const refused = /^the copy is not opened/;
	await expect(opened(pieces.slice(0, -1))).rejects.toThrow(refused);
	await expect(opened([head, two, one, ...rest])).rejects.toThrow(refused);
	await expect(opened([head, changed, two, ...rest])).rejects.toThrow(refused);
	await expect(opened(pieces, "b")).rejects.toThrow(refused);
	await expect(opened(pieces, "a", [OTHER])).rejects.toThrow(refused);
});
