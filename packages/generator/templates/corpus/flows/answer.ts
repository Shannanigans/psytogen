import {
	askUntil,
	flow,
	inStep,
	type Model,
	type OfferedFlow,
	offer,
	priced,
	routed,
	step,
} from "@psytogen/flow";
import { personal } from "@psytogen/flow/personal";
import type { AgentTypeEnding } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { type ModelName, RATES } from "../../../providers/models/models.ts";
import { roleOf } from "{{roleOf}}";
import { FLOWS } from "../../Journal/limits.ts";
import type { Deps } from "../deps.ts";
import type { Retrieved } from "../retrieval.ts";
import { Scope } from "../scope.ts";
import { query } from "../services/query.ts";
import { search } from "../services/search.ts";
import { TOOLS } from "./answer.tools.ts";
// psytogen:imports

export const NAME = "{{Module}}.answer";

export const K = 5;

export const TURNS = 4;

export const ANSWER_MODEL: ModelName = "default";

export const Input = Schema.Struct({
	id: Schema.String,
	question: personal(Schema.String),
	scope: Scope,
});
export type Input = typeof Input.Type;

export const INSTRUCTIONS =
	"Answer the question from the sources you are shown alone, naming each source you use as [<document>#<chunk>]. When they do not answer it, say so.";

export const promptOf = (retrieved: Retrieved): string =>
	[
		`Question: ${retrieved.query}`,
		"Sources:",
		...retrieved.sources.map(
			(source) => `[${source.document}#${source.chunk}] ${source.text}`,
		),
	].join("\n\n");

const modelOf = (models: Readonly<Record<ModelName, Model<Error>>>) =>
	routed({
		models,
		rule: () => ({ model: ANSWER_MODEL, reason: "the module's answer model" }),
	});

export interface Answer {
	readonly question: string;
	readonly answer: string | null;
	readonly ended?: Extract<AgentTypeEnding, "budget" | "unpriced" | "refused">;
}

const refused = (question: string): Answer => ({
	question,
	answer: null,
	ended: "refused",
});

export interface Limits {
	readonly BUDGET: number | undefined;
	readonly OUTPUT_TOKENS: number | undefined;
}

export const definition = (
	deps: Deps,
	limits: Limits = FLOWS[NAME],
): OfferedFlow<Input, Answer, unknown> => {
	const { BUDGET, OUTPUT_TOKENS } = limits;
	const model = modelOf(deps.models);
	return priced(
		offer(
			flow(
				NAME,
				(input) =>
					Effect.gen(function* () {
						const retrieved = yield* step(
							"retrieve",
							inStep(search, { query: input.question, k: K }, roleOf, {
								whose: "starter",
							}),
						).pipe(
							Effect.catchTag("StepRefused", () => Effect.succeed(undefined)),
						);
						if (retrieved === undefined) return refused(input.question);
						const asked = yield* askUntil("answer", model, {
							whose: "starter",
							instructions: INSTRUCTIONS,
							messages: [{ role: "user", text: promptOf(retrieved) }],
							tools: TOOLS,
							turns: TURNS,
							maxOutputTokens: OUTPUT_TOKENS,
						}).pipe(
							Effect.catchTag("StepRefused", () => Effect.succeed(undefined)),
						);
						if (asked === undefined) return refused(input.question);
						const last = asked.answers.at(-1);
						if (last?.type === "ask_refused") {
							return {
								question: input.question,
								answer: null,
								ended: last.reason,
							};
						}
						return {
							question: input.question,
							answer: last?.type === "model_answered" ? last.text : null,
						};
					}),
				{
					version: "1",
					input: Input,
					may: () => inStep(query, {}, roleOf),
					waits: { retry: { answer: "{{retryAnswer}}" } },
					migrations: {
						// psytogen:migrations
					},
				},
			),
			TOOLS,
		),
		{ rates: RATES, budget: BUDGET },
	);
};
