import {
	type RequestAddress,
	type Rule,
	userOf,
	userParty,
} from "@psytogen/flow";
import { Effect } from "effect";
import { type Approvers, REQUESTS } from "./agent-type.js";

export const UNASKABLE = (name: string) => ({
	reason: `no one can be asked for ${name}: its rule admits no role, and not the person you act for, without the record the call reads`,
	next: "tell the person no one can be asked for it here",
});

const theirs = (id: string) => ({
	owner: id,
	starter: userParty(id),
	callers: [userParty(id)],
});

const ANOTHERS = theirs("another");

export const approversFrom =
	(
		rules: Readonly<Record<string, Rule<never>>>,
		roles: ReadonlyArray<string>,
	): Approvers =>
	(call, party) => {
		const asks = Object.hasOwn(rules, call.name) ? rules[call.name] : undefined;
		const id = userOf(party);
		const admits = (role: string | null, record?: object, as = "") => {
			try {
				return (
					asks?.(
						{ source: "agent", user: { id: as, role } },
						record as never,
					) === true
				);
			} catch {
				return false;
			}
		};
		if (asks === undefined || admits(null)) {
			return id === undefined
				? Effect.fail(REQUESTS.nobody(call.name))
				: Effect.succeed([userParty(id)]);
		}
		const may: RequestAddress[] = [
			...(id !== undefined && admits(null, theirs(id), id)
				? [userParty(id)]
				: []),
			...roles
				.filter((role) => admits(role) && admits(role, ANOTHERS))
				.map((role): RequestAddress => `role:${role}`),
		];
		return may.length > 0
			? Effect.succeed(may)
			: Effect.fail(
					id === undefined ? REQUESTS.nobody(call.name) : UNASKABLE(call.name),
				);
	};
