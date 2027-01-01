import type { Fact } from "./facts.ts";

// docs:apply
export type State = { stage: "none" | "asked" | "confirmed" | "removed" };

export const initial: State = { stage: "none" };

export function apply(_state: State, fact: Fact): State {
	switch (fact.type) {
		case "MailingListAsked":
			return { stage: "asked" };
		case "MailingListConfirmed":
			return { stage: "confirmed" };
		case "MailingListRemoved":
			return { stage: "removed" };
	}
}
// docs:end
