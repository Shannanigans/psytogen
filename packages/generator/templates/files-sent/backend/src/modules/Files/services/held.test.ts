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
import { MOST_MESSAGE_FILES, NONE } from "../../Journal/limits.ts";
import { stored } from "../gateways/stored.ts";
import { KEEP_REFUSED } from "../rule.ts";
import { held, NOT_HELD } from "./held.ts";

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

const most = MOST_MESSAGE_FILES as number | typeof NONE;

const ran = <A>(effect: Effect.Effect<A, unknown>) =>
	Effect.runPromise(Effect.result(effect));

test("held asks the store under the caller's own id alone, so a hash another person keeps is refused in the words of one no one keeps; it answers the files it found, a message naming none at once, and refuses one naming more than MOST_MESSAGE_FILES before the store is asked", async () => {
	const asked: string[] = [];
	const keptBy = (owner: string) =>
		replaceGateway(stored, (person: string) =>
			Effect.sync(() => {
				asked.push(person);
				return person === owner;
			}),
		);
	const named = (count: number) => Array.from({ length: count }, () => FILE);
	const taken = most === NONE ? 2 : Math.min(most, 2);
	if (taken > 0) {
		const answers = [];
		for (const owner of ["bob", "nobody"]) {
			answers.push(
				await ran(
					keptBy(owner)(
						runService(held, { files: named(1) }, ADA, memoryStore()),
					),
				),
			);
		}
		expect(answers[0]).toEqual(answers[1]);
		expect(answers[0]).toMatchObject({
			_tag: "Failure",
			failure: { reason: NOT_HELD.reason(1), kind: "invalid" },
		});
		expect(
			await ran(
				keptBy("ada")(
					runService(held, { files: named(taken) }, FOR_ADA, memoryStore()),
				),
			),
		).toMatchObject({ _tag: "Success", success: named(taken) });
		expect(asked).toEqual(["ada", "ada", ...named(taken).map(() => "ada")]);
	}
	asked.length = 0;
	expect(
		await ran(
			keptBy("ada")(runService(held, { files: [] }, ITSELF, memoryStore())),
		),
	).toMatchObject({ _tag: "Success", success: [] });
	expect(
		await ran(
			keptBy("ada")(runService(held, { files: [FILE] }, ITSELF, memoryStore())),
		),
	).toMatchObject({
		_tag: "Failure",
		failure: { reason: KEEP_REFUSED.reason },
	});
	if (most !== NONE && most < 1000) {
		expect(
			await ran(
				keptBy("ada")(
					runService(held, { files: named(most + 1) }, ADA, memoryStore()),
				),
			),
		).toMatchObject({ _tag: "Failure", failure: { kind: "invalid" } });
	}
	expect(asked).toEqual([]);
});
