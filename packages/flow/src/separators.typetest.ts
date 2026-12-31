import { Effect } from "effect";
import { guard, pass, step, wait } from "./flow.js";
import { scriptedModel } from "./model.js";
import type { Fixed } from "./separators.js";
import { ask, askUntil, runGranted } from "./tool.js";

declare const person: string;
declare const round: number;
declare const party: `user:${string}`;
declare const partly: "due" | `due ${string}`;

const NAME = "due";
const NAMES = ["due", "kept"] as const;
const ran = Effect.succeed({ result: null });
const model = scriptedModel([]);

export const fixed = [
	step("due", ran),
	step(NAME, ran, { key: round }),
	step("due", ran, { key: person, attempts: 2 }),
	step(round > 1 ? "due" : "kept", ran),
	...NAMES.map((name) => step(name, ran)),
	wait("rest", "1 hour", { key: person }),
	guard("review", Effect.succeed(pass)),
	ask("turn", model, { key: `${round}-${person}`, prompt: "" }),
	askUntil("turn", model, { key: round, prompt: "", tools: [], turns: 1 }),
	runGranted("request", person, { key: round, tools: [] }),
	step("followUp", ran, { ...{ key: person } }),
];

export const wrapped = <const N>(name: Fixed<N>) => step(name, ran);
export const through = wrapped("due");
// @ts-expect-error a wrapper refuses what the step does
export const throughBuilt = wrapped(person);

// @ts-expect-error a string
export const built = step(person, ran);
// @ts-expect-error a template holding a string
export const template = step(`due ${person}`, ran);
// @ts-expect-error a template holding a number
export const numbered = step(`due${round}`, ran, { attempts: 2 });
// @ts-expect-error text put together
export const joined = step(["due", person].join(" "), ran, {
	timeout: "1 second",
});
// @ts-expect-error a string by another type's name
export const branded = step(party, ran);
// @ts-expect-error a union one of whose members is no fixed text
export const mixed = step(partly, ran);
// @ts-expect-error any
export const any = step(JSON.parse("0"), ran);
// @ts-expect-error a wrapper's own string
export const passed = (name: string) => step(name, ran);
// @ts-expect-error a key written into the name
export const keyedName = step("due-1", ran);
// @ts-expect-error a run's separator
export const run = step("due/run", ran);
// @ts-expect-error a space, as text built as the body runs is written
export const spaced = step("due one", ran);
// @ts-expect-error a number, as an id holds
export const digits = step("due1", ran);
// @ts-expect-error a template made const
export const constant = step(`due${person}` as const, ran);
// @ts-expect-error a string whose case alone is known
export const upper = step(`due${person as Uppercase<string>}`, ran);
// @ts-expect-error a generic held to a string
export const generic = <T extends string>(name: T) => step(name, ran);
// @ts-expect-error a string that satisfies a wider type
export const satisfied = step(person satisfies string, ran);
// @ts-expect-error a string by another's literal prefix
export const prefixed = step(`due${party}`, ran);
// @ts-expect-error nothing
export const empty = step("", ran);
// @ts-expect-error a timer's
export const timer = wait(`rest ${round}`, "1 hour");
// @ts-expect-error a guard's
export const guarded = guard(person, Effect.succeed(pass));
// @ts-expect-error an ask's
export const asked = ask(`turn-${round}`, model, { prompt: "" });
// @ts-expect-error a loop's
export const looped = askUntil(person, model, {
	prompt: "",
	tools: [],
	turns: 1,
});
// @ts-expect-error a granted run's
export const granted = runGranted(person, person, { tools: [] });
