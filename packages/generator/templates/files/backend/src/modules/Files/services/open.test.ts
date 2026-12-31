import { Readable } from "node:stream";
import {
	type Calling,
	memoryStore,
	replaceGateway,
	runService,
} from "@psytogen/flow";
import { download } from "@psytogen/runtime";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { ADMIN } from "../../../providers/procedures/roles.ts";
import { opened } from "../gateways/opened.ts";
import { NOT_KEPT } from "../rule.ts";
import { open } from "./open.ts";

const HASH = "a".repeat(64);

const FOR_ADA: Calling = {
	source: "agent",
	user: { id: "ada" },
	agent: { id: "support", acts: "sender" },
};
const ITSELF: Calling = {
	source: "agent",
	user: undefined,
	agent: { id: "support", acts: "itself", role: ADMIN },
};

test("open looks under the caller's own id alone, a person's or the person's an agent acts for; another person, an admin, an agent acting for itself and a stranger are told one thing, the last two before the store is reached", async () => {
	const looked: string[] = [];
	const file = download(Readable.from([]), {
		type: "image/png",
		size: 0,
		name: HASH,
	});
	const ran = (caller: Calling) =>
		Effect.runPromise(
			Effect.result(
				runService(open, { sha256: HASH }, caller, memoryStore()),
			).pipe(
				replaceGateway(opened, (person: string) =>
					Effect.sync(() => {
						looked.push(person);
						return person === "ada" ? file : undefined;
					}),
				),
			),
		);
	for (const caller of [callerOn("http", { id: "ada" }), FOR_ADA]) {
		expect(await ran(caller)).toMatchObject({ _tag: "Success" });
	}
	for (const caller of [
		callerOn("http", { id: "bob" }),
		callerOn("http", { id: "root", role: ADMIN }),
		ITSELF,
		callerOn("http", undefined),
	]) {
		expect(await ran(caller)).toMatchObject({
			_tag: "Failure",
			failure: { ...NOT_KEPT, kind: "not found" },
		});
	}
	expect(looked).toEqual(["ada", "ada", "bob", "root"]);
});
