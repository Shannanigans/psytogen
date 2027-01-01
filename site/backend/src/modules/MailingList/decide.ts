import type { Fact, Why } from "./facts.ts";
import type { State } from "./state.ts";

export type Command =
	| { type: "ask"; id: string }
	| { type: "confirm"; id: string }
	| { type: "remove"; id: string; why: Why };

/** The facts a command leaves, none where the entry is not at a stage that takes it. */
export function decide({ stage }: State, command: Command): Fact[] {
	const { id } = command;
	switch (command.type) {
		case "ask":
			return stage === "none" ? [{ type: "MailingListAsked", id }] : [];
		case "confirm":
			return stage === "asked" ? [{ type: "MailingListConfirmed", id }] : [];
		case "remove":
			return stage === "asked" ||
				(stage === "confirmed" &&
					(command.why === "left" || command.why === "refused"))
				? [{ type: "MailingListRemoved", id, why: command.why }]
				: [];
	}
}
