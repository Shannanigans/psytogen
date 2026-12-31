import type { Fact } from "./facts.ts";
import type { State } from "./state.ts";

export type Command =
	| { type: "create"; id: string }
	| { type: "note"; id: string; text: string };

export function decide(state: State, command: Command): Fact[] {
	switch (command.type) {
		case "create":
			if (state.id !== null) throw new Error("Order already exists");
			return [{ type: "OrderCreated", id: command.id }];
		case "note":
			if (state.id === null) throw new Error("no such Order");
			return [{ type: "OrderNoted", id: command.id, text: command.text }];
	}
}
