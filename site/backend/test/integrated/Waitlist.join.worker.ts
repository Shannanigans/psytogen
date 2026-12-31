import { flowOn, workerMain } from "@psytogen/flow";
import { testDeps } from "../../src/modules/Waitlist/deps.ts";
import { definition } from "../../src/modules/Waitlist/flows/join.ts";

const entity = process.env.ENTITY ?? "0123456789abcdef0123456789abcdef";
const subject = definition(testDeps());
const id = flowOn(subject.name, entity);

workerMain({
	flows: [subject],
	start:
		process.env.MODE === "start"
			? [
					{
						flow: subject,
						id,
						input: { id: entity },
						by: "user:ada",
					},
				]
			: [],
	untilIdle: true,
});
