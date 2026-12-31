import { postgresStore, runService, runWorker } from "@psytogen/flow";
import { Effect } from "effect";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { definition } from "../../src/modules/{{Module}}/flows/ingest.ts";
import { add } from "../../src/modules/{{Module}}/services/add.ts";
import { useFlows } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { scriptedCorpus } from "../{{Module}}.scripted.ts";

const MODULE = "{{Module}}";
const entity = process.env.ENTITY ?? `${MODULE}-1`;
const subject = definition(
	testDeps({ pause: Number(process.env.WAIT_MS ?? 0) }),
);

const program = Effect.scoped(
	Effect.gen(function* () {
		useFlows([subject]);
		const store = yield* postgresStore(process.env.DATABASE_URL ?? "");
		yield* store.setup;
		if (process.env.MODE === "start") {
			yield* runService(
				add,
				{
					id: entity,
					title: "One",
					text: "a refund is issued within fourteen days of the return",
				},
				{ source: "command", user: { id: "ada", role: ADMIN } },
				store,
			);
		}
		yield* runWorker({
			store,
			worker: process.env.WORKER ?? "",
			flows: [subject],
			untilIdle: true,
		});
	}),
).pipe(scriptedCorpus([]));

Effect.runPromise(program).catch((error: unknown) => {
	console.error(error);
	process.exitCode = 1;
});
