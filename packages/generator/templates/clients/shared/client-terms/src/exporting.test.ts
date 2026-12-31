import { expect, test, vi } from "vitest";
import { keptOf, unsavedOf, wholeExport } from "./exporting.ts";

const row = (id: string) => ({ from: "note", id, data: { text: id } });
const refused = (code: string) =>
	Object.assign(new Error(), { data: { code } });

test("an export is asked to its last page, past an empty one, and again where too many were asked", async () => {
	const ask = vi
		.fn()
		.mockResolvedValueOnce({ person: "ada", items: [row("1")], next: "a" })
		.mockResolvedValueOnce({ person: "ada", items: [], next: "b" })
		.mockRejectedValueOnce(refused("TOO_MANY_REQUESTS"))
		.mockResolvedValueOnce({ person: "ada", items: [row("2")] });
	const wait = vi.fn(async () => {});
	expect(await wholeExport(ask, wait)).toEqual({
		person: "ada",
		items: [row("1"), row("2")],
	});
	expect(ask.mock.calls.map(([page]) => page.before)).toEqual([
		undefined,
		"a",
		"b",
		"b",
	]);
	expect(wait).toHaveBeenCalledTimes(1);
});

test("a page refused otherwise, or for too long, fails the whole export", async () => {
	const wait = vi.fn(async () => {});
	const ask = vi
		.fn()
		.mockResolvedValueOnce({ person: "ada", items: [row("1")], next: "a" })
		.mockRejectedValue(refused("FORBIDDEN"));
	await expect(wholeExport(ask, wait)).rejects.toThrow();
	expect(ask).toHaveBeenCalledTimes(2);
	ask.mockRejectedValue(refused("TOO_MANY_REQUESTS"));
	await expect(wholeExport(ask, wait)).rejects.toThrow();
	expect(ask).toHaveBeenCalledTimes(6);
});

test("a kept file is a link of the page's own origin, and another holding's link is none", () => {
	const own = { from: "note", id: "1", data: { link: "/mine" } };
	const link = "https://a.test/api/files/ab";
	expect(
		keptOf([own, { from: "files", id: "ab", data: { size: 3, link } }]),
	).toEqual([{ link: "/api/files/ab", size: 3 }]);
});

test("an export stopped by an ended session is told in the server's words, and any other in the page's", () => {
	const ended = Object.assign(refused("UNAUTHORIZED"), { message: "sign in" });
	expect(unsavedOf(ended)).toBe("sign in");
	expect(unsavedOf(refused("FORBIDDEN"))).toMatch(/^This account may not/);
	expect(unsavedOf(new Error("lost"))).toMatch(/^Your data could not/);
});
