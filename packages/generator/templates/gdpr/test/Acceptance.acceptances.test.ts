import {
	type Calling,
	postgresStore,
	rebuildReadModel,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import {
	rebuilds,
	registration,
} from "../../src/modules/Acceptance/registration.ts";
import { accept } from "../../src/modules/Acceptance/services/accept.ts";
import { acceptancesList } from "../../src/modules/Acceptance/services/acceptancesList.ts";
import { owed } from "../../src/modules/Acceptance/services/owed.ts";
import { withdraw } from "../../src/modules/Acceptance/services/withdraw.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { callerOn } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

vi.mock("../../src/modules/Policies/policies.ts", () => {
	const versions = [
		{
			version: 1,
			from: "2026-01-01",
			text: "text",
			hash: "hash 1",
			askAgain: false,
		},
	];
	return {
		terms: { name: "terms", asks: "acceptance", versions },
		news: { name: "news", asks: "consent", versions },
	};
});

const callerOf = (id: string, role: string | null = null): Calling =>
	callerOn("trpc", { id, role });

test("what a person owes is read as they answer, nobody else's moved, and an admin reads who accepted a version of a policy, a page at a time, as a rebuild folds it again", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = projected(yield* postgresStore(url), [registration]);
					const owes = (id: string) =>
						Effect.map(
							runService(owed, {}, callerOf(id), store),
							({ owed: all }) => all.map((each) => each.policy),
						);
					const accepts = (id: string, policy: string) =>
						runService(
							accept,
							{ policies: [{ policy, version: 1 }] },
							callerOf(id),
							store,
						);
					expect(yield* owes("ada")).toEqual(["terms", "news"]);
					yield* accepts("ada", "terms");
					expect(yield* owes("ada")).toEqual(["news"]);
					yield* accepts("ada", "news");
					yield* runService(
						withdraw,
						{ policy: "news" },
						callerOf("ada"),
						store,
					);
					expect(yield* owes("ada")).toEqual([]);
					expect(yield* owes("bob")).toEqual(["terms", "news"]);
					yield* accepts("bob", "terms");

					yield* accepts("bob", "news");

					const page = (policy: string, before?: string) =>
						runService(
							acceptancesList,
							{
								...{ policy, version: 1, limit: 1 },
								...(before === undefined ? {} : { before }),
							},
							callerOf("root", ADMIN),
							store,
						);
					const read = (policy: string) =>
						Effect.gen(function* () {
							const first = yield* page(policy);
							const second = yield* page(policy, first.next);
							const third = yield* page(policy, second.next);
							return [first, second, third].flatMap((each) =>
								each.items.map(({ person, standing, hash }) => [
									person,
									standing,
									hash,
								]),
							);
						});
					expect(yield* read("terms")).toEqual([
						["ada", "accepted", "hash 1"],
						["bob", "accepted", "hash 1"],
					]);
					const consents = [
						["ada", "withdrawn", "hash 1"],
						["bob", "accepted", "hash 1"],
					];
					expect(yield* read("news")).toEqual(consents);
					yield* store.sql`DELETE FROM acceptance_answers`;
					expect(yield* read("news")).toEqual([]);
					const entry = rebuilds.acceptances;
					if (entry === undefined) throw new Error("no rebuild");
					yield* rebuildReadModel(store, entry);
					expect(yield* read("news")).toEqual(consents);
				}),
			),
		),
	);
});
