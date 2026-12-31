import { memoryStore, runService, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { beforeEach, expect, test, vi } from "vitest";
import { callerOn } from "../../../../test/callers.ts";
import { entityId } from "../facts.ts";
import { ANSWER_REFUSED } from "../rule.ts";
import { accept } from "./accept.ts";
import { owed } from "./owed.ts";
import { withdraw } from "./withdraw.ts";

const stated = vi.hoisted(() => {
	const versions = ["2026-01-01", "2026-02-01", "2999-01-01"].map(
		(from, i) => ({
			version: i + 1,
			from,
			text: `text ${i + 1}`,
			hash: `hash ${i + 1}`,
			askAgain: false,
		}),
	);
	return {
		terms: { name: "terms", asks: "acceptance", versions },
		news: { name: "news", asks: "consent", versions },
		notice: { name: "notice", asks: "nothing", versions },
		coming: { name: "coming", asks: "consent", versions: versions.slice(2) },
	};
});
vi.mock("../../Policies/policies.ts", () => stated);

const ADA = callerOn("trpc", { id: "ada" });

let store: Store;
beforeEach(() => {
	store = memoryStore();
});

const accepted = (policy: string, version: number, caller = ADA) =>
	Effect.runPromise(
		Effect.result(
			runService(accept, { policies: [{ policy, version }] }, caller, store),
		),
	);
const withdrawn = (policy: string, caller = ADA) =>
	Effect.runPromise(
		Effect.result(runService(withdraw, { policy }, caller, store)),
	);
const written = () => Effect.runPromise(store.load(entityId("ada")));

const refusedAs = (kind: string) => ({
	_tag: "Failure",
	failure: { kind },
});

test("nobody signed in is refused each, nothing written", async () => {
	const nobody = callerOn("trpc", undefined);
	const failure = { _tag: "Failure", failure: ANSWER_REFUSED };
	expect(await accepted("terms", 2, nobody)).toMatchObject(failure);
	expect(await withdrawn("news", nobody)).toMatchObject(failure);
	expect(
		await Effect.runPromise(Effect.result(runService(owed, {}, nobody, store))),
	).toMatchObject(failure);
	expect(await written()).toEqual([]);
});

test("the version in force is accepted with its hash, once however often it is called", async () => {
	for (let i = 0; i < 2; i++) {
		expect(await accepted("terms", 2)).toMatchObject({ _tag: "Success" });
	}
	expect(await written()).toMatchObject([
		{
			payload: {
				type: "PolicyAccepted",
				policy: "terms",
				version: 2,
				hash: "hash 2",
				person: "ada",
			},
		},
	]);
});

test("an earlier version, one to come, one that is not there, a policy not yet in force and an unknown one are refused alike", async () => {
	const first = await accepted("nothing of the name", 1);
	expect(first).toMatchObject(refusedAs("not found"));
	for (const [policy, version] of [
		["terms", 1],
		["terms", 3],
		["terms", 9],
		["coming", 3],
	] as const) {
		expect(await accepted(policy, version)).toEqual(first);
	}
	expect(await accepted("notice", 2)).toMatchObject(refusedAs("invalid"));
	expect(await written()).toEqual([]);
});

test("a consent given is withdrawn once; terms, a consent never given and an unknown policy are refused", async () => {
	expect(await withdrawn("news")).toMatchObject(refusedAs("invalid"));
	expect(await withdrawn("terms")).toMatchObject(refusedAs("invalid"));
	expect(await withdrawn("none")).toMatchObject(refusedAs("not found"));
	await accepted("news", 2);
	for (let i = 0; i < 2; i++) {
		expect(await withdrawn("news")).toMatchObject({ _tag: "Success" });
	}
	expect((await written()).map((fact) => fact.kind)).toEqual([
		"PolicyAccepted",
		"ConsentWithdrawn",
	]);
});

const answered = (
	policies: { policy: string; version: number }[],
	declined: { policy: string; version: number }[],
) =>
	Effect.runPromise(
		Effect.result(runService(accept, { policies, declined }, ADA, store)),
	);
const at2 = (policy: string) => ({ policy, version: 2 });

test("several are answered in one commit or none, and a consent alone is declined, once", async () => {
	expect(await answered([at2("terms")], [at2("none")])).toMatchObject(
		refusedAs("not found"),
	);
	expect(await answered([], [at2("terms")])).toMatchObject(
		refusedAs("invalid"),
	);
	expect(await answered([at2("news")], [at2("news")])).toMatchObject(
		refusedAs("invalid"),
	);
	expect(await written()).toEqual([]);
	for (let i = 0; i < 2; i++) {
		expect(await answered([at2("terms")], [at2("news")])).toMatchObject({
			_tag: "Success",
		});
	}
	expect((await written()).map((fact) => fact.kind)).toEqual([
		"PolicyAccepted",
		"ConsentDeclined",
	]);
	expect(await accepted("news", 2)).toMatchObject({ _tag: "Success" });
	expect(await withdrawn("news")).toMatchObject({ _tag: "Success" });
});
