import {
	type Calling,
	type FileRef,
	memoryStore,
	replaceGateway,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { put } from "../gateways/put.ts";
import { KEEP_REFUSED } from "../rule.ts";
import { upload } from "./upload.ts";

const FILE: FileRef = {
	sha256: "a".repeat(64),
	mediaType: "image/png",
	size: 8,
};

const ADA = callerOn("http", { id: "ada" });
const FOR_ADA: Calling = {
	source: "agent",
	user: { id: "ada" },
	agent: { id: "support", acts: "sender" },
};
const ITSELF: Calling = {
	source: "agent",
	user: undefined,
	agent: { id: "support", acts: "itself", role: "staff" },
};

const ran = <A>(effect: Effect.Effect<A, unknown>) =>
	Effect.runPromise(Effect.result(effect));

test("upload keeps a file under the id of the person signed in, or of the person an agent acts for, never another; an agent acting for itself, and a caller signed out, are refused before the store is reached", async () => {
	const kept: string[] = [];
	const keep = replaceGateway(put, (person: string) =>
		Effect.sync(() => {
			kept.push(person);
			return FILE;
		}),
	);
	const bytes = new Uint8Array(8);
	for (const caller of [ADA, FOR_ADA]) {
		expect(
			await ran(keep(runService(upload, { bytes }, caller, memoryStore()))),
		).toMatchObject({ _tag: "Success", success: FILE });
	}
	for (const caller of [ITSELF, callerOn("http", undefined)]) {
		expect(
			await ran(keep(runService(upload, { bytes }, caller, memoryStore()))),
		).toMatchObject({
			_tag: "Failure",
			failure: { reason: KEEP_REFUSED.reason },
		});
	}
	expect(kept).toEqual(["ada", "ada"]);
});
