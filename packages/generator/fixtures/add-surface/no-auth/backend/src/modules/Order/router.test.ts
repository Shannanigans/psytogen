import { describe, expect, test } from "vitest";
import { called } from "../../../test/callers.ts";
import { moduleRouter } from "./router.ts";

type Call = (input: { id: string }) => Promise<unknown>;

function callerFor({ path }: { path: string }) {
	return (): Promise<unknown> => {
		const caller = moduleRouter.createCaller(called()) as unknown as Record<
			string,
			Call
		>;
		const call = caller[path];
		if (call === undefined) throw new Error(`no procedure ${path}`);
		return call({ id: "one" });
	};
}

describe("the module's procedures, each called as its access says", () => {
	test("find answers by its access", async () => {
		const call = callerFor({
			path: "find",
		});
		await expect(call()).resolves.toEqual({
			id: "one",
		});
	});
	test("watch answers by its access", async () => {
		const call = callerFor({
			path: "watch",
		});
		await expect(
			call().then((answer) =>
				(answer as AsyncIterable<unknown>)[Symbol.asyncIterator]().next(),
			),
		).resolves.toEqual({ done: false, value: { id: "one" } });
	});
	// psytogen:tests
});
