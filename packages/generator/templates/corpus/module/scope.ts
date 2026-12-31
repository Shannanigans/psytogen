import type { Calling, Rule } from "@psytogen/flow";
import { Schema } from "effect";

export const Scope = Schema.Union([
	Schema.Struct({ documents: Schema.Literal("all") }),
	Schema.Struct({ documents: Schema.Literal("none") }),
	Schema.Struct({ documents: Schema.Literal("owned"), by: Schema.String }),
]);

export type Scope = typeof Scope.Type;

export const ALL: Scope = { documents: "all" };
export const NONE: Scope = { documents: "none" };

export type Read = Rule<{
	readonly owner: string | undefined;
	readonly agent?: boolean;
}>;

export interface ReadIn {
	readonly agent: boolean;
	readonly within?: Scope;
}

export function scopeOf(rule: Read, caller: Calling, read: ReadIn): Scope {
	const admitted = admittedTo(rule, caller, read.agent);
	const { within } = read;
	if (within === undefined || covers(within, admitted)) return admitted;
	return covers(admitted, within) ? within : NONE;
}

function admittedTo(rule: Read, caller: Calling, agent: boolean): Scope {
	if (rule(caller, { owner: undefined, agent })) return ALL;
	const { user } = caller;
	if (user === undefined) return NONE;
	return rule(caller, { owner: user.id, agent })
		? { documents: "owned", by: user.id }
		: NONE;
}

export function covers(scope: Scope, other: Scope): boolean {
	switch (other.documents) {
		case "none":
			return true;
		case "all":
			return scope.documents === "all";
		case "owned":
			return (
				scope.documents === "all" ||
				(scope.documents === "owned" && scope.by === other.by)
			);
	}
}

export function admits(scope: Scope, owner: string | undefined): boolean {
	switch (scope.documents) {
		case "all":
			return true;
		case "none":
			return false;
		case "owned":
			return owner !== undefined && owner === scope.by;
	}
}
