import type { PostgresStore } from "@psytogen/flow";
import { flow, step } from "@psytogen/flow";
import { retrieve } from "../retrieval.ts";

type Sql = PostgresStore["sql"];

export const definition = (sql: Sql) =>
	flow("Document.answer", function* (input: { id: string; query: string }) {
		yield* step("retrieve", () => retrieve(sql, input.id, input.query));
	});
