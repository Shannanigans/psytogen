import { describe, expect, test, vi } from "vitest";
import { noPurge, type Purge, purgePaths } from "./purge.ts";

function recording(): Purge & { calls: string[][] } {
	const calls: string[][] = [];
	return {
		calls,
		purge: async (paths) => {
			calls.push([...paths]);
		},
	};
}

const ADAPTERS: [string, () => Purge][] = [
	["noPurge", () => noPurge],
	["a fake recording its calls", recording],
];

describe.each(ADAPTERS)("the purge contract: %s", (_name, make) => {
	test("purge resolves to nothing, for paths and for none", async () => {
		const adapter = make();
		await expect(adapter.purge(["/orders/o-1"])).resolves.toBeUndefined();
		await expect(adapter.purge([])).resolves.toBeUndefined();
	});
});

describe("purgePaths", () => {
	test("each path once, in one call; none for no path", async () => {
		const fake = recording();
		await purgePaths(fake, ["/a", "/b", "/a"]);
		await purgePaths(fake, []);
		expect(fake.calls).toEqual([["/a", "/b"]]);
	});

	test("a failing adapter is printed on one line, never thrown", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const failing: Purge = {
			purge: async () => {
				throw new Error("down");
			},
		};
		await expect(purgePaths(failing, ["/a"])).resolves.toBeUndefined();
		expect(error).toHaveBeenCalledWith("purge failed: down");
		error.mockRestore();
	});
});
