import type { Fact } from "./facts.ts";
import type { State } from "./state.ts";

export type Command = { type: "create"; id: string; by?: string };

export function decide(state: State, command: Command): Fact[] {
	switch (command.type) {
		case "create":
			if (state.id !== null) throw new Error("{{Name}} already exists");
			return [
				{
					type: "{{Name}}Created",
					id: command.id,
					...(command.by === undefined ? {} : { by: command.by }),
				},
			];
	}
}
