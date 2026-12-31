import { Effect, Schema } from "effect";
import { flow, waitFor } from "../../../src/flow.js";
import type { Model } from "../../../src/model.js";
import type { Rates } from "../../../src/rate.js";
import type { AnyTool } from "../../../src/tool.js";
import { ask, offer, priced } from "../../../src/tool.js";
import { TOOLS } from "./refund.tools.js";

export const NAME = "refund";

export const Input = Schema.Struct({ orderId: Schema.String });
export type Input = typeof Input.Type;

export interface Deps<ME> {
	readonly model: Model<ME>;
	readonly rates: Rates;
	readonly prompt?: string | undefined;
}

export const body = <ME, T extends AnyTool>(
	deps: Deps<ME>,
	tools: ReadonlyArray<T>,
	input: Input,
) =>
	Effect.gen(function* () {
		const answer = yield* ask("triage", deps.model, {
			prompt: `${deps.prompt ?? "help with order"} ${input.orderId}`,
			tools,
		});
		const approval = yield* waitFor<{ readonly approve: boolean }>("approval");
		return { answer: answer.type, approved: approval.approve };
	});

export const definition = <ME>(deps: Deps<ME>) =>
	priced(
		offer(
			flow(NAME, (input) => body(deps, TOOLS, input), {
				version: "1",
				input: Input,
				waits: {
					approval: {
						answer: "anyone",
						payload: Schema.Struct({ approve: Schema.Boolean }),
					},
				},
			}),
			TOOLS,
		),
		{ rates: deps.rates },
	);
