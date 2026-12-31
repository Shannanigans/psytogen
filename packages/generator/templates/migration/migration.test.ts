import { historyAt, memoryStore, migrate } from "@psytogen/flow";
import { Effect, Option } from "effect";
import { expect, test } from "vitest";
import { testDeps } from "../deps.ts";
import { definition, NAME } from "./{{flow}}.ts";

const FROM = "{{from}}";
const FILE = "{{flow}}.from-{{from}}.history.json";
const HISTORY = `${import.meta.dirname}/${FILE}`;
const NONE = `nothing is shown: no history of an instance version ${FROM} started; write one: pnpm psytogen history <flow id> --out backend/src/modules/{{Module}}/flows/${FILE}`;

const subject = definition(testDeps());

test(`${NAME}: a dry migration from version ${FROM} finds no problem at any fact the recorded instance stood at`, async ({
	skip,
}) => {
	const history = await Effect.runPromise(
		historyAt(HISTORY, () => Effect.fail(NONE)).pipe(Effect.option),
	);
	if (Option.isNone(history)) return skip(NONE);
	const { id, facts } = history.value;
	const own = facts.filter((fact) => fact.entityId === id);
	const others = facts.filter((fact) => fact.entityId !== id);
	expect(own[0]?.payload.version).toBe(FROM);
	const stood = own.filter(
		({ kind }) => kind !== "flow_completed" && kind !== "flow_closed",
	);
	for (const { seq, kind } of stood) {
		const store = memoryStore({
			facts: [...others, ...own.filter((fact) => fact.seq <= seq)],
		});
		const shown = await Effect.runPromise(migrate(store, subject, id));
		expect(shown.problem, `at ${kind}, fact ${seq}`).toBeUndefined();
	}
});
