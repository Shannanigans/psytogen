import { type Address, type Calling, ipOf } from "@psytogen/flow";
import type { Context, Session } from "../src/providers/procedures/trpc.ts";

export const TEST_ADDRESS: Address = ipOf({ ip: "192.0.2.1" });

export const called = (
	session: Session = null,
	ip: Address = TEST_ADDRESS,
): Context => ({ session, ip });

export function callerOn(
	source: Calling["source"],
	user: Calling["user"],
): Calling {
	switch (source) {
		case "agent":
		case "step":
		case "command":
			return { source, user };
		default:
			return { source, user, address: TEST_ADDRESS };
	}
}
