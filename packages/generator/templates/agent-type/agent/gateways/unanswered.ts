import { type Calling, gateway } from "@psytogen/flow";
import { Effect } from "effect";

const MOST_NAMED = 1000;

const named = new Set<string>();

export const noAgentLine = (user: NonNullable<Calling["user"]>): string =>
	`agents: no agent answers user:${user.id} (${user.role ? `role ${user.role}` : "no role"}); let them talk with one by naming user:${user.id}, signed-in or a role they hold among an agent's callers (agent.configure)\n`;

export const unanswered = gateway(
	(user: NonNullable<Calling["user"]>) =>
		Effect.sync(() => {
			if (named.has(user.id)) return;
			if (named.size >= MOST_NAMED) named.clear();
			named.add(user.id);
			process.stderr.write(noAgentLine(user));
		}),
	{ sends: false, reaches: "the server's log" },
);
