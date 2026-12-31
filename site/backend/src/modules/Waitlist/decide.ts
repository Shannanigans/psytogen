import type { Fact } from "./facts.ts";
import type { State } from "./state.ts";

export type Command = { type: "join"; id: string };

export function decide(state: State, command: Command): Fact[] {
	switch (command.type) {
		case "join":
			if (state.id !== null)
				throw new Error("the entry is already on the waitlist");
			return [{ type: "WaitlistJoined", id: command.id }];
	}
}
