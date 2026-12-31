import { flowOn, workerMain } from "@psytogen/flow";
import { testDeps } from "../../src/modules/Order/deps.ts";
import { definition } from "../../src/modules/Order/flows/fulfil.ts";

const MODULE = "Order";
const entity = process.env.ENTITY ?? `${MODULE}-1`;
const subject = definition(
	testDeps({ pause: Number(process.env.WAIT_MS ?? 0) }),
);

workerMain({
	flows: [subject],
	start:
		process.env.MODE === "start"
			? [
					{
						flow: subject,
						id: flowOn(subject.name, entity),
						input: { id: entity },
						by: "user:ada",
					},
				]
			: [],
	untilIdle: true,
});
