import {
	type Calling,
	memoryStore,
	runService,
	type Store,
	startFlow,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { called, TEST_ADDRESS } from "../../../test/callers.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { FLOWS } from "../Journal/limits.ts";
import { testDeps } from "./deps.ts";
import { entityId } from "./facts.ts";
import { definition, NAME as INGEST } from "./flows/ingest.ts";
import { registration } from "./registration.ts";
import { moduleRouter } from "./router.ts";
import { CHANGE_REFUSED, mayChange, mayWrite, WRITE_REFUSED } from "./rule.ts";
import { add, TAKEN } from "./services/add.ts";
import { get } from "./services/get.ts";
import { replace } from "./services/replace.ts";
import { withdraw } from "./services/withdraw.ts";
import { initial } from "./state.ts";

const DOCUMENT = {
	title: "One".slice(0, FLOWS[INGEST].TITLE),
	text: "a refund is issued within fourteen days".slice(0, FLOWS[INGEST].TEXT),
};

const RECEIVED = "{{Module}}Received";

const ROLES: Readonly<Record<string, string>> = { carol: "staff", root: ADMIN };

const WRITERS: ReadonlyArray<{ label: string; by?: string }> = [
	{ label: "ada", by: "ada" },
	{ label: "carol", by: "carol" },
	{ label: "root", by: "root" },
	{ label: "nobody" },
];

const callerOf = (by: string | undefined): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: by === undefined ? undefined : { id: by, role: ROLES[by] ?? null },
});

function signedIn(id: string) {
	return { user: { id, role: ROLES[id] ?? null } };
}

const facts = async (store: Store, id: string) => ({
	document: await Effect.runPromise(store.load(entityId(id))),
	flow: await Effect.runPromise(store.load(`${INGEST}:${id}`)),
});

const added = (store: Store, id: string, by: string | undefined) =>
	Effect.runPromise(
		Effect.result(runService(add, { id, ...DOCUMENT }, callerOf(by), store)),
	);

beforeEach(() => useFlows(registration.flows));

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

describe("adding a document asks the write rule of its caller", () => {
	test("the service: a writer the rule refuses is refused with its words, nothing written; one it admits is the document's owner, its ingestion begun by them in the same commit", async () => {
		const store = memoryStore();
		for (const each of WRITERS) {
			const id = `s-${each.label}`;
			const ran = await added(store, id, each.by);
			const written = await facts(store, id);
			if (mayWrite(callerOf(each.by))) {
				expect(ran, each.label).toMatchObject({
					_tag: "Success",
					success: { id },
				});
				expect(
					written.document.map((f) => f.payload),
					each.label,
				).toMatchObject([{ type: RECEIVED, id, ...DOCUMENT }]);
				expect(written.document[0]?.payload.by, each.label).toBe(each.by);
				expect(written.flow[0]?.payload, each.label).toMatchObject({
					type: "flow_started",
					flow: INGEST,
					input: { id },
				});
				expect(written.flow[0]?.payload.by, each.label).toBe(
					each.by === undefined ? undefined : `user:${each.by}`,
				);
			} else {
				expect(ran, each.label).toMatchObject({
					_tag: "Failure",
					failure: WRITE_REFUSED,
				});
				expect(written, each.label).toEqual({ document: [], flow: [] });
			}
		}
	});

	test("the ingestion's start in the router: a writer the rule refuses is answered FORBIDDEN with its words, nothing recorded; one it admits adds the document; a caller with no session is the start's builder's", async () => {
		const store = memoryStore();
		useFlowStore(store);
		for (const each of WRITERS) {
			const id = `w-${each.label}`;
			const start = moduleRouter.createCaller(
				each.by === undefined ? called() : called(signedIn(each.by)),
			).ingestStart;
			const started = start({ id, ...DOCUMENT });
			if (each.by === undefined) {
				await expect(started, each.label).rejects.toMatchObject({
					code: "UNAUTHORIZED",
				});
			} else if (mayWrite(callerOf(each.by))) {
				await expect(started, each.label).resolves.toEqual({ id });
			} else {
				await expect(started, each.label).rejects.toMatchObject({
					code: "FORBIDDEN",
					message: `${WRITE_REFUSED.reason}; next: ${WRITE_REFUSED.next}`,
				});
			}
			const written = await facts(store, id);
			const admitted = each.by !== undefined && mayWrite(callerOf(each.by));
			expect(written.document.length, each.label).toBe(admitted ? 1 : 0);
			expect(written.flow.length, each.label).toBe(admitted ? 1 : 0);
		}
	});

	test("an id already held is refused in the same words whoever holds it, nothing more written; a writer the rule refuses is told only the rule's words, held or not", async () => {
		const store = memoryStore();
		const holders = WRITERS.filter((each) => mayWrite(callerOf(each.by)));
		for (const holder of holders) {
			await added(store, `h-${holder.label}`, holder.by);
		}
		for (const each of WRITERS) {
			for (const holder of holders) {
				const id = `h-${holder.label}`;
				const before = await facts(store, id);
				const ran = await added(store, id, each.by);
				expect(ran, `${each.label} on ${id}`).toMatchObject({
					_tag: "Failure",
					failure: mayWrite(callerOf(each.by))
						? { reason: TAKEN.reason(id), next: TAKEN.next, kind: "conflict" }
						: WRITE_REFUSED,
				});
				expect(await facts(store, id), `${each.label} on ${id}`).toEqual(
					before,
				);
			}
		}
	});

	test("an id whose ingestion was begun another way, with no document, is refused as taken: no document is written with no ingestion to carry it", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			startFlow(store, {
				flow: definition(testDeps()),
				id: `${INGEST}:begun`,
				input: { id: "begun" },
			}),
		);
		const ran = await added(store, "begun", "root");
		expect(ran).toMatchObject({
			_tag: "Failure",
			failure: {
				reason: TAKEN.reason("begun"),
				next: TAKEN.next,
				kind: "conflict",
			},
		});
		expect((await facts(store, "begun")).document).toEqual([]);
	});

	test("the owner is the caller, never a field of the input, through the router and through the service", async () => {
		const store = memoryStore();
		useFlowStore(store);
		const routed = { id: "routed", ...DOCUMENT, by: "ada" };
		const direct = { id: "direct", ...DOCUMENT, by: "ada" };
		await moduleRouter
			.createCaller(called(signedIn("root")))
			.ingestStart(routed);
		await Effect.runPromise(runService(add, direct, callerOf("root"), store));
		for (const id of ["routed", "direct"]) {
			const written = await facts(store, id);
			expect(written.document[0]?.payload.by, id).toBe("root");
			expect(written.flow[0]?.payload.by, id).toBe("user:root");
		}
	});
});

describe("replacing and withdrawing a document asks the change rule of its caller", () => {
	const replaced = (store: Store, id: string, by: string | undefined) =>
		Effect.runPromise(
			Effect.result(
				runService(replace, { id, ...DOCUMENT }, callerOf(by), store),
			),
		);
	const withdrawn = (store: Store, id: string, by: string | undefined) =>
		Effect.runPromise(
			Effect.result(runService(withdraw, { id }, callerOf(by), store)),
		);

	test("a caller the change rule refuses is refused in the words a free id gets, nothing written; one it admits replaces, the owner kept and the next revision's ingestion begun by them, or withdraws; a withdrawn document is read as none and its id taken for good; an id of a revision's form is refused", async () => {
		const store = memoryStore();
		useFlowStore(store);
		await Effect.runPromise(
			runService(
				add,
				{ id: "held", ...DOCUMENT },
				{ source: "command", user: { id: "ada", role: ADMIN } },
				store,
			),
		);
		const admits = (by: string | undefined, id: string) =>
			mayChange(callerOf(by), { owner: id === "held" ? "ada" : undefined });
		const before = await facts(store, "held");
		for (const each of WRITERS) {
			for (const id of ["held", "free"]) {
				if (admits(each.by, id)) continue;
				const label = `${each.label} on ${id}`;
				expect(await replaced(store, id, each.by), label).toMatchObject({
					_tag: "Failure",
					failure: {
						reason: CHANGE_REFUSED.reason(id),
						next: CHANGE_REFUSED.next,
					},
				});
				expect(await withdrawn(store, id, each.by), label).toMatchObject({
					_tag: "Failure",
					failure: {
						reason: CHANGE_REFUSED.reason(id),
						next: CHANGE_REFUSED.next,
					},
				});
			}
		}
		expect(await facts(store, "held")).toEqual(before);
		const changers = WRITERS.filter((each) => admits(each.by, "held"));
		for (const [at, each] of changers.entries()) {
			const revision = at + 2;
			expect(await replaced(store, "held", each.by), each.label).toMatchObject({
				_tag: "Success",
				success: { id: "held", revision },
			});
			const ingestion = await Effect.runPromise(
				store.load(`${INGEST}:held@${revision}`),
			);
			expect(ingestion[0]?.payload, each.label).toMatchObject({
				type: "flow_started",
				input: { id: `held@${revision}` },
			});
			expect(ingestion[0]?.payload.by, each.label).toBe(`user:${each.by}`);
		}
		const { document } = await facts(store, "held");
		expect(document.map((fact) => fact.payload)).toMatchObject([
			{ type: RECEIVED, by: "ada" },
			...changers.map(() => ({ type: "{{Module}}Replaced" })),
		]);
		const last = changers.at(-1);
		if (last !== undefined) {
			expect(await withdrawn(store, "held", last.by)).toMatchObject({
				_tag: "Success",
				success: { id: "held" },
			});
			expect(
				await Effect.runPromise(
					runService(get, { id: "held" }, callerOf("root"), store),
				),
			).toEqual({ state: initial, seq: 0 });
		}
		for (const each of WRITERS.filter((w) => mayWrite(callerOf(w.by)))) {
			expect(await added(store, "held", each.by), each.label).toMatchObject({
				_tag: "Failure",
				failure: { reason: TAKEN.reason("held") },
			});
			expect(await added(store, "other@2", each.by), each.label).toMatchObject({
				_tag: "Failure",
				failure: { kind: "invalid" },
			});
		}
	});
});
