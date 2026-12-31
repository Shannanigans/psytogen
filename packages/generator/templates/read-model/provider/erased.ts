import { eraseStream, type NewFact, postgresStore } from "@psytogen/flow";
import { emptied } from "@psytogen/flow/personal";
import type { Registration } from "@psytogen/runtime";
import { Effect } from "effect";
import { projected } from "../src/providers/offers/offers.ts";
import { withTestDatabase } from "./database.ts";

const textsOf = (value: unknown): readonly string[] =>
	typeof value === "string"
		? [value]
		: typeof value === "object" && value !== null
			? Object.values(value).flatMap(textsOf)
			: [];

export async function textsLeft(
	registration: Registration,
	id: string,
	given: readonly NewFact[],
): Promise<readonly string[]> {
	const { facts } = registration;
	if (facts === undefined) throw new Error("the module registers no facts");
	const kept = new Set(
		given.flatMap((fact) => textsOf(emptied(facts.Fact, fact))),
	);
	const personal = new Set(
		given.flatMap(textsOf).filter((text) => !kept.has(text)),
	);
	const left = new Set<string>();
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = projected(
						yield* postgresStore(url, {
							facts: [facts],
							rebuilds: Object.values(registration.rebuilds),
						}),
						[registration],
					);
					yield* store.append([
						{ entityId: id, facts: given, versions: facts.versions },
					]);
					const people = yield* store.sql<{
						person: string;
					}>`SELECT person FROM person_streams WHERE holds AND person <> ''`;
					for (const { person } of people) {
						yield* eraseStream(store, id, { person, by: "user:admin" });
					}
					const tables = yield* store.sql<{
						name: string;
					}>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT IN ('facts', 'person_marks', '_prisma_migrations')`;
					for (const { name } of tables) {
						const rows = yield* store.sql<{
							text: string;
						}>`SELECT t::text AS text FROM ${store.sql(name)} AS t`;
						for (const text of personal) {
							if (rows.some((row) => row.text.includes(text))) left.add(text);
						}
					}
				}),
			),
		),
	);
	return [...left];
}
