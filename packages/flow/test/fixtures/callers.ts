import type { Address, Calling } from "../../src/door.js";
import { ipOf, provideCaller } from "../../src/door.js";

export const AT: Address = ipOf({ ip: "192.0.2.1" });

export const person = (id?: string, role?: string): Calling => ({
	source: "command",
	user:
		id === undefined
			? undefined
			: { id, ...(role === undefined ? {} : { role }) },
});

export const sentBy = (id?: string, role?: string) =>
	provideCaller(person(id, role));
