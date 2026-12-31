import { describe, expect, test } from "vitest";
import { called } from "../../../test/callers.ts";
import { moduleRouter } from "./router.ts";

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

export function sessionWith(role: string | null): Session {
	return { user: { id: "user", role } };
}

type Call = (input: { id: string }) => Promise<unknown>;

function callerFor({ path }: { path: string }) {
	return (session: Session): Promise<unknown> => {
		const caller = moduleRouter.createCaller(
			called(session),
		) as unknown as Record<string, Call>;
		const call = caller[path];
		if (call === undefined) throw new Error(`no procedure ${path}`);
		return call({ id: "one" });
	};
}

describe("the module's procedures, each called as its access says", () => {
	test("get answers by its access", async () => {
		const call = callerFor({
			path: "get",
		});
		await expect(call(null)).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
		await expect(call(sessionWith(null))).resolves.toEqual({
			id: "one",
		});
	});
	test("find answers by its access", async () => {
		const call = callerFor({
			path: "find",
		});
		await expect(call(null)).resolves.toEqual({
			id: "one",
		});
		await expect(call(sessionWith(null))).resolves.toEqual({
			id: "one",
		});
	});
	test("remove answers by its access", async () => {
		const call = callerFor({
			path: "remove",
		});
		await expect(call(null)).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
		await expect(call(sessionWith(null))).rejects.toMatchObject({
			code: "FORBIDDEN",
		});
		await expect(call(sessionWith("admin"))).resolves.toEqual({
			id: "one",
		});
	});
	test("watch answers by its access", async () => {
		const call = callerFor({
			path: "watch",
		});
		await expect(call(null)).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
		await expect(
			call(sessionWith(null)).then((answer) =>
				(answer as AsyncIterable<unknown>)[Symbol.asyncIterator]().next(),
			),
		).resolves.toEqual({ done: false, value: { id: "one" } });
	});
	// psytogen:tests
});
