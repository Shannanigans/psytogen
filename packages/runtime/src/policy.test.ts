import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { inForce, policy, type StatedPolicyVersion } from "./policy.js";

let directory: string;
beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "psytogen-policy-"));
	writeFileSync(join(directory, "1.md"), "An example.\r\n");
	writeFileSync(join(directory, "empty.md"), " \n");
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const file = (name: string) => pathToFileURL(join(directory, name));
const version = (
	number: number,
	from: string,
	text = file("1.md"),
): StatedPolicyVersion => ({ version: number, from, text, askAgain: false });
const terms = (...versions: [StatedPolicyVersion, ...StatedPolicyVersion[]]) =>
	policy({ name: "terms", asks: "acceptance", versions });

describe("policy", () => {
	test("holds each version's text and its hash, the same whichever line endings its file has", () => {
		expect(terms(version(1, "2026-01-01")).versions).toEqual([
			{
				version: 1,
				from: "2026-01-01",
				text: "An example.\n",
				hash: createHash("sha256").update("An example.\n").digest("hex"),
				askAgain: false,
			},
		]);
	});

	test("refuses, naming the policy and the fix, what would leave a version unread or two in doubt", () => {
		const first = version(1, "2026-01-01");
		const refused = (
			fix: string,
			...versions: [StatedPolicyVersion, ...StatedPolicyVersion[]]
		) =>
			expect(() => terms(...versions), JSON.stringify(versions)).toThrow(
				new RegExp(`^the policy terms: .*: ${fix}`),
			);
		refused("write it at ", version(1, "2026-01-01", file("none.md")));
		refused("write it at ", version(1, "2026-01-01", file("empty.md")));
		refused("write it yyyy-mm-dd", version(1, "2026-02-30"));
		refused("write it yyyy-mm-dd", version(1, "1 January 2026"));
		refused("number the versions", version(1.5, "2026-01-01"));
		refused("state them oldest first", first, version(1, "2026-02-01"));
		refused("give it a later day", first, version(2, "2026-01-01"));
	});
});

test("the version in force is the last whose day has come, a day beginning at 00:00 UTC", () => {
	const held = terms(version(1, "2026-01-01"), version(2, "2026-03-01"));
	const at = (time: string) => inForce(held, new Date(time))?.version;
	expect(at("2025-12-31T23:59:59.999Z")).toBeUndefined();
	expect(at("2026-01-01T00:00:00.000Z")).toBe(1);
	expect(at("2026-02-28T23:59:59.999Z")).toBe(1);
	expect(at("2026-03-01T00:00:00.000Z")).toBe(2);
	expect(at("2030-01-01T00:00:00.000Z")).toBe(2);
});
