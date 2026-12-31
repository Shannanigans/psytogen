import type { History, Model, Rates } from "@psytogen/flow";
import { DEFAULT_MODEL, DEVELOPMENT_MODEL } from "@psytogen/model";
import { nameInMetrics } from "@psytogen/runtime";
import { google } from "./adapters/model/google/index.ts";
import { announce } from "./keys.ts";
import type { MODEL_NAMES } from "./names.ts";
import { on, ratesOf } from "./ports/model.ts";

export function announceModels(): void {
	announce();
}

export function realHistory(history: History): History {
	const answered = history.facts.flatMap((fact) => {
		const { step, cost } = fact.payload as {
			readonly step?: unknown;
			readonly cost?: { readonly answered?: unknown };
		};
		return cost?.answered === DEVELOPMENT_MODEL
			? [`${fact.entityId} ${String(step)}`]
			: [];
	});
	if (answered.length > 0) {
		throw new Error(
			`eval: the history of ${history.id} holds the development model's answers (${answered.join(", ")}); next: record it again with its model's key set, or delete it to record it on a scripted model`,
		);
	}
	return history;
}

export type ModelName = (typeof MODEL_NAMES)[number];

export const TEST_MODEL: ModelName = "default";

export const MODELS: Readonly<Record<ModelName, Model<Error>>> = {
	default: on(google, DEFAULT_MODEL),
	// psytogen:model-adapters
};

export const RATES: Rates = ratesOf(MODELS);

nameInMetrics("model", [...Object.keys(RATES), DEVELOPMENT_MODEL]);

export const withTestModel = (
	model: Model<Error>,
): Readonly<Record<ModelName, Model<Error>>> => ({
	...MODELS,
	[TEST_MODEL]: model,
});
