import { Effect, Schema } from "effect";
import { flow } from "../../../src/flow.js";
import type { Model } from "../../../src/model.js";
import type { Rates } from "../../../src/rate.js";
import type { AnyTool, AskAnswer } from "../../../src/tool.js";
import { ask, askUntil, offer, priced } from "../../../src/tool.js";

export interface SupportTools<ME, T extends AnyTool> {
	readonly model: Model<ME>;
	readonly tools: ReadonlyArray<T>;
}

export const supportFlow = <ME, T extends AnyTool>(
	given: SupportTools<ME, T>,
) =>
	offer(
		flow(
			"support",
			(input) =>
				Effect.gen(function* () {
					const prompt = `help with order ${input.orderId}`;
					const first = yield* ask("triage", given.model, {
						prompt,
						tools: given.tools,
					});
					if (first.type !== "tool_called" || first.name !== "describe") {
						return first;
					}
					return yield* ask("act", given.model, {
						prompt: `${prompt}\n\ndescribe answered: ${JSON.stringify(first.output)}`,
						tools: given.tools,
					});
				}),
			{ version: "1", input: Schema.Struct({ orderId: Schema.String }) },
		),
		given.tools,
	);

const MeteredInput = Schema.Struct({
	plans: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});
export type MeteredInput = typeof MeteredInput.Type;

export interface Metered<ME> {
	readonly model: Model<ME>;
	readonly rates: Rates;
	readonly budget?: number | undefined;
}

const METERED_ASKS = ["first", "second", "third"] as const;

export const meteredFlow = <ME>(given: Metered<ME>) =>
	priced(
		offer(
			flow(
				"metered",
				(input) =>
					Effect.gen(function* () {
						const answers: Array<AskAnswer> = [];
						for (const name of METERED_ASKS) {
							const plan = input.plans?.[name];
							answers.push(
								yield* ask(name, given.model, {
									prompt: `the ${name} question`,
									tools: [],
									hint: plan === undefined ? {} : { plan },
								}),
							);
						}
						return answers;
					}),
				{
					version: "1",
					input: MeteredInput,
				},
			),
			[],
		),
		{ rates: given.rates, budget: given.budget },
	);

export interface Loop<ME, T extends AnyTool> {
	readonly model: Model<ME>;
	readonly tools: ReadonlyArray<T>;
	readonly turns: number;
	readonly until?: ((answer: AskAnswer) => boolean) | undefined;
}

export const loopFlow = <ME, T extends AnyTool>(given: Loop<ME, T>) =>
	offer(
		flow(
			"loop",
			({ orderId }) =>
				askUntil("turn", given.model, {
					prompt: `help with order ${orderId}`,
					tools: given.tools,
					turns: given.turns,
					until: given.until,
				}),
			{ version: "1", input: Schema.Struct({ orderId: Schema.String }) },
		),
		given.tools,
	);
