import { expect, test } from "vitest";
import { failedOver, stayedPaused } from "./deploy.js";

test("a deploy that no longer states the migration says whom it still holds and that nothing is to be done where every server has it", () => {
	const before = { by: "one, 2026-01-01T00:00:00.000Z", without: "1_rename" };
	expect(stayedPaused(before, undefined)).toBe(
		"an earlier deploy (one, 2026-01-01T00:00:00.000Z) keeps paused any server whose code lacks the migration 1_rename; this one states nothing in its place, which alone holds once it pauses the servers; next: nothing where every server left has that migration, else stop this deploy and state --stay-paused 1_rename again",
	);
	expect(stayedPaused(before, "2_drop")).toContain(
		"this one states --stay-paused 2_drop in its place",
	);
});

test("a failed deploy says that a server with the migration serves and one without it stays paused", () => {
	expect(failedOver("1_rename")).toBe(
		"failed; a server whose code has the migration 1_rename serves whole again, over the database as the steps above left it, and one whose code lacks it stays paused; next: deploy again, or let that one write by node backend/deploy/pause.ts end",
	);
	expect(failedOver(undefined)).not.toContain("paused");
});
