import { Readable } from "node:stream";
import { Stream } from "effect";
import { expect, test } from "vitest";
import { download, isDownload, savedAs } from "./download.js";

const FILE = { type: "image/png", size: 4, name: "a.png" };

const closed = (body: Readable) =>
	new Promise<void>((resolve) => body.once("close", resolve));

test("a download gives its body's bytes in order, and closes the body once read, left part way or left while it waits for more", async () => {
	const whole = Readable.from([Buffer.from("ab"), Buffer.from("cd")]);
	const file = download(whole, FILE);
	expect([isDownload(file), isDownload(Stream.empty)]).toEqual([true, false]);
	const read: string[] = [];
	for await (const chunk of Stream.toAsyncIterable(file)) {
		read.push(Buffer.from(chunk).toString());
	}
	expect(read).toEqual(["ab", "cd"]);
	expect(whole.destroyed).toBe(true);

	const left = Readable.from([Buffer.from("ab"), Buffer.from("cd")]);
	for await (const _ of Stream.toAsyncIterable(download(left, FILE))) break;
	expect(left.destroyed).toBe(true);

	const silent = new Readable({ read: () => {} });
	const sent = Readable.from(Stream.toAsyncIterable(download(silent, FILE)));
	sent.once("data", () => {});
	silent.push(Buffer.from("ab"));
	await new Promise((resolve) => sent.once("data", resolve));
	const done = closed(silent);
	sent.destroy();
	await done;

	const unread = new Readable({ read: () => {} });
	download(unread, FILE).close();
	expect(unread.destroyed).toBe(true);
});

test("a file's name is no way out of its header, whoever chose it", () => {
	expect(savedAs("a b.png")).toBe('attachment; filename="a b.png"');
	expect(savedAs('a"; x="\r\nset-cookie: é\ud800\\%41.html')).toBe(
		`attachment; filename="a_; x=___set-cookie: ____41.html"; filename*=UTF-8''a%22%3B%20x%3D%22%0D%0Aset-cookie%3A%20%C3%A9%EF%BF%BD%5C%2541.html`,
	);
});
