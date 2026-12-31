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
	// psytogen:tests
});
