import {
	type Calling,
	flow,
	inStep,
	JournalStore,
	type PostgresStore,
	postgresStore,
	runFlow,
	runService,
	scriptedEmbedder,
	step,
	userParty,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { definition as ingest } from "../../src/modules/{{Module}}/flows/ingest.ts";
import { DIMS } from "../../src/providers/models/gateways/embed.ts";
import { registration } from "../../src/modules/{{Module}}/registration.ts";
import { nearest } from "../../src/modules/{{Module}}/retrieval.ts";
import { mayRead } from "../../src/modules/{{Module}}/rule.ts";
import * as scopes from "../../src/modules/{{Module}}/scope.ts";
import { list } from "../../src/modules/{{Module}}/services/list.ts";
import { search } from "../../src/modules/{{Module}}/services/search.ts";
import { roleOf } from "../../src/modules/Auth/repository.ts";
import { projected, useFlows } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { withTestDatabase } from "../database.ts";
import { ingestedAsAdmin } from "../{{Module}}.ingested.ts";
import { scriptedCorpus } from "../{{Module}}.scripted.ts";

const MODULE = "{{Module}}";

const ADAS = { id: "of-ada", title: "Ada", text: "quartz lantern meridian" };

const BOBS = Array.from({ length: 60 }, (_, i) => ({
	id: `of-bob-${i + 1}`,
	title: `Bob ${i + 1}`,
	text: `bob note ${i + 1}: the garden needs watering on day ${i + 1}`,
}));

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = projected(yield* postgresStore(url), [registration]);
				useFlows(registration.flows);
				for (const [document, by] of [
					[ADAS, "ada"],
					...BOBS.map((each) => [each, "bob"] as const),
				] as const) {
					yield* ingestedAsAdmin(ingest(testDeps()), store, document, by).pipe(
						scriptedCorpus([]),
					);
				}
				useFlows(undefined);
				yield* use(store);
			}),
		),
	);
}

const searched = (
	store: PostgresStore,
	text: string,
	k: number,
	scope: scopes.Scope,
) =>
	Effect.gen(function* () {
		const embedder = scriptedEmbedder(DIMS);
		const [vector] = (yield* embedder.embed({ values: [text] })).vectors;
		const sources = yield* nearest({
			text,
			vector: vector ?? [],
			model: embedder.id,
			k,
			scope,
		}).pipe(Effect.provideService(JournalStore, store));
		return sources.map((source) => source.document);
	});

const user = (store: PostgresStore, id: string, role: string | null) =>
	store.sql`
		INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role)
		VALUES (${id}, ${id}, ${`${id}@example.com`}, false, now(), now(), ${role})`;

const retrievedBy = (store: PostgresStore, by: string, text: string) =>
	Effect.gen(function* () {
		const reading = flow(
			`${MODULE}.reading`,
			(_) => step("retrieve", inStep(search, { query: text, k: 5 }, roleOf)),
			{ version: "1", input: Schema.Struct({ id: Schema.String }) },
		);
		const id = `${MODULE}.reading:${by}-${Date.now()}`;
		yield* runFlow(reading, {
			store,
			id,
			input: { id: by },
			worker: "test",
			by: userParty(by),
		}).pipe(scriptedCorpus([]));
		const done = (yield* store.load(id)).find(
			(fact) => fact.kind === "step_completed",
		);
		const result = done?.payload.result as
			| { readonly sources: ReadonlyArray<{ document: string }> }
			| undefined;
		return (result?.sources ?? []).map((source) => source.document);
	});

describe(`${MODULE}'s reads on pgvector`, () => {
	test("a scope is applied before the ranking: ada's one document found for her among sixty of bob's by its vector alone, and none of bob's answered her", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const ada: scopes.Scope = { documents: "owned", by: "ada" };
					const bob: scopes.Scope = { documents: "owned", by: "bob" };
					for (const query of BOBS.slice(0, 20)) {
						expect(yield* searched(store, query.text, 5, ada)).toEqual([
							ADAS.id,
						]);
						const bobs = yield* searched(store, query.text, 5, bob);
						expect(bobs).toHaveLength(5);
						expect(bobs).not.toContain(ADAS.id);
						expect(bobs[0]).toBe(query.id);
					}
					expect(
						yield* searched(store, BOBS[0]?.text ?? "", 5, {
							documents: "none",
						}),
					).toEqual([]);
					expect(
						yield* searched(store, BOBS[0]?.text ?? "", 5, {
							documents: "all",
						}),
					).toHaveLength(5);
				}),
			),
		);
	}, 120_000);

	test("a step's reader holds the role the user table holds when it runs: admin, none, a user it does not hold, and admin once set to NULL", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* user(store, "root", "admin");
					yield* user(store, "eve", null);
					const expected = (id: string, role: string | null) =>
						[ADAS, ...BOBS]
							.filter((document) =>
								scopes.admits(
									scopes.scopeOf(
										mayRead,
										{ source: "step", user: { id, role } },
										{ agent: false },
									),
									document === ADAS ? "ada" : "bob",
								),
							)
							.map((document) => document.id);
					const text = ADAS.text;
					const check = (id: string, role: string | null) =>
						Effect.gen(function* () {
							const got = yield* retrievedBy(store, id, text);
							const allowed = expected(id, role);
							expect(
								got.every((each) => allowed.includes(each)),
								id,
							).toBe(true);
							expect(got, id).toHaveLength(Math.min(5, allowed.length));
							if (allowed.includes(ADAS.id)) {
								expect(got[0], id).toBe(ADAS.id);
							}
						});
					yield* check("root", "admin");
					yield* check("eve", null);
					yield* check("ghost", null);
					yield* check("ada", null);
					yield* store.sql`UPDATE "user" SET role = NULL WHERE id = 'root'`;
					yield* check("root", null);
				}),
			),
		);
	}, 120_000);

	test("the list answers each caller a page of the documents the read rule admits them to alone, by the owner's column in its statement: an admin, each owner, another person and nobody", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const users: ReadonlyArray<Calling["user"]> = [
						{ id: "root", role: ADMIN },
						{ id: "ada", role: null },
						{ id: "bob", role: null },
						{ id: "eve", role: null },
						undefined,
					];
					for (const user of users) {
						const caller: Calling = { source: "command", user };
						const scope = scopes.scopeOf(mayRead, caller, { agent: false });
						const allowed = [ADAS, ...BOBS]
							.filter((document) =>
								scopes.admits(scope, document === ADAS ? "ada" : "bob"),
							)
							.map((document) => document.id);
						const page = yield* runService(list, { limit: 50 }, caller, store);
						const got = page.items.map((item) => item.id);
						const label = user?.id ?? "nobody";
						expect(
							got.every((each) => allowed.includes(each)),
							label,
						).toBe(true);
						expect(got, label).toHaveLength(Math.min(50, allowed.length));
					}
				}),
			),
		);
	}, 120_000);
});
