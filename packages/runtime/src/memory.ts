import { agentAt, agentParty, type Store } from "@psytogen/flow";
import { Effect } from "effect";

const MEMORY = "Memory";

export type MemoryKey = {
	readonly agent: string;
	readonly party: string;
	readonly day: string;
};

export const memoryAt = (agent: string, flow: string): string =>
	agentAt(flow) === undefined ? agent : agentParty(agent);

export const memoriesOf = (agent: string): readonly [string, string] => [
	agent,
	agentParty(agent),
];

export const memoryOf = ({ agent, party, day }: MemoryKey): string =>
	`${agent}/${party}/${day}`;

/** Read from the day's facts and not its id: a day kept while an agent had one memory may hold both. */
export const holdsShared = (store: Store, id: string) =>
	id.startsWith(`${MEMORY}:`)
		? Effect.map(store.load(id), (facts) =>
				facts.some(({ payload }) => {
					const { flow } = payload as { readonly flow?: unknown };
					return typeof flow === "string" && agentAt(flow) !== undefined;
				}),
			)
		: Effect.succeed(false);
