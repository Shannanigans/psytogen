import { expect, test } from "vitest";
import { forbidden, gone, idSlug, movedTo, notFound } from "./http.ts";

test("each helper answers its status: 404, 301 with its location, 410", () => {
	expect(notFound().status).toBe(404);
	const moved = movedTo("/cards/7/new-name");
	expect(moved.status).toBe(301);
	expect(moved.headers.get("location")).toBe("/cards/7/new-name");
	expect(gone().status).toBe(410);
});

test("a refusal answers 403, its body the message given", async () => {
	const refusal = forbidden("one: not admitted");
	expect(refusal.status).toBe(403);
	expect(await refusal.json()).toEqual({ message: "one: not admitted" });
});

test("an entity's path tail is its id, encoded, then its slug", () => {
	expect(idSlug("o-1", "first")).toBe("o-1/first");
	expect(idSlug("a/b", "x")).toBe("a%2Fb/x");
});
