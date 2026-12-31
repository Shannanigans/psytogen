import { port } from "@psytogen/flow";
import type { Effect } from "effect";

export interface Mailer {
	readonly send: (to: string, text: string) => Effect.Effect<void>;
}

const contract = (adapter: Mailer) => adapter.send("a@example.com", "hi");

export const mailerPort = port("Mailer", contract);
