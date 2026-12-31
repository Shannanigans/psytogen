import { Schema } from "effect";
import type { Fact } from "./facts.ts";
import { apply, initial, type State, standingOf } from "./state.ts";

export const AgentId = Schema.String.check(
	Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/),
);

export type Configure = {
	type: "configure";
	id: string;
	persona: string;
	model: string;
	tools: readonly string[];
	delegates?: readonly string[] | undefined;
	responsibilities?: string | undefined;
	role?: string | undefined;
	callers: readonly string[];
	by: string;
};

export type Command = Configure | { type: "retire"; id: string; by: string };

export type Delegates = ReadonlyMap<string, State>;

function twice(names: readonly string[]): string | undefined {
	return names.find((name, i) => names.indexOf(name) !== i);
}

export function decide(
	state: State,
	command: Command,
	delegates: Delegates = new Map(),
	models?: readonly string[],
): Fact[] {
	switch (command.type) {
		case "configure": {
			if (standingOf(state) === "retired") {
				throw new Error(`agent ${command.id} is retired`);
			}
			const tool = twice(command.tools);
			if (tool !== undefined)
				throw new Error(`the tool ${tool} is named twice`);
			if (command.callers === undefined || command.callers.length === 0) {
				throw new Error(
					`agent ${command.id} would answer no one: name its callers`,
				);
			}
			const caller = twice(command.callers);
			if (caller !== undefined) {
				throw new Error(`the caller ${caller} is named twice`);
			}
			const unwritten = command.callers.find(
				(each) => /\s/.test(each) || each.split(":").includes(""),
			);
			if (unwritten !== undefined) {
				throw new Error(
					`the caller ${JSON.stringify(unwritten)} holds a space or an empty part`,
				);
			}
			const named = command.delegates ?? [];
			const delegate = twice(named);
			if (delegate !== undefined) {
				throw new Error(`the delegate ${delegate} is named twice`);
			}
			for (const name of named) {
				const standing = standingOf(delegates.get(name) ?? initial, models);
				if (standing !== "usable") {
					throw new Error(`the delegate ${name} is ${standing}`);
				}
			}
			const fact: Fact = {
				type: "AgentConfigured",
				id: command.id,
				persona: command.persona,
				model: command.model,
				tools: [...command.tools],
				...(command.delegates === undefined
					? {}
					: { delegates: [...command.delegates] }),
				...(command.responsibilities === undefined
					? {}
					: { responsibilities: command.responsibilities }),
				...(command.role === undefined ? {} : { role: command.role }),
				callers: [...command.callers],
				by: command.by,
			};
			if (standingOf(apply(state, fact), models) === "unmodelled") {
				throw new Error(
					`agent ${command.id} would be unmodelled: the model ${JSON.stringify(command.model)} is not among the project's models (${(models ?? []).join(", ")})`,
				);
			}
			return [fact];
		}
		case "retire": {
			const standing = standingOf(state);
			if (standing !== "usable") {
				throw new Error(`agent ${command.id} is ${standing}`);
			}
			return [{ type: "AgentRetired", by: command.by }];
		}
	}
}
