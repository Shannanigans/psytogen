import { adapter, rates, tieredRate } from "@psytogen/flow";
import { DEFAULT_XAI_MODEL, xaiModel } from "@psytogen/model";
import { Effect } from "effect";
import { XAI_API_KEY } from "../../../../env/env.ts";
import { keyed } from "../../../keys.ts";
import { development, type Models, modelPort } from "../../../ports/model.ts";

const RATES = rates({
	"grok-4.20-0309-non-reasoning": tieredRate(
		{ input: 1.25, output: 2.5, cachedInput: 0.2 },
		{ from: 200_000, input: 2.5, output: 5, cachedInput: 0.4 },
	),
	"grok-4.20-0309-reasoning": tieredRate(
		{ input: 1.25, output: 2.5, cachedInput: 0.2 },
		{ from: 200_000, input: 2.5, output: 5, cachedInput: 0.4 },
	),
	"grok-4.3": tieredRate(
		{ input: 1.25, output: 2.5, cachedInput: 0.2 },
		{ from: 200_000, input: 2.5, output: 5, cachedInput: 0.4 },
	),
	"grok-4.5": tieredRate(
		{ input: 2, output: 6, cachedInput: 0.3 },
		{ from: 200_000, input: 4, output: 12, cachedInput: 0.6 },
	),
	"grok-4.6": tieredRate(
		{ input: 2, output: 6, cachedInput: 0.5 },
		{ from: 200_000, input: 4, output: 12, cachedInput: 1 },
	),
	"grok-4.7": tieredRate(
		{ input: 2, output: 6, cachedInput: 0.5 },
		{ from: 200_000, input: 4, output: 12, cachedInput: 1 },
	),
});

export const xai = adapter(
	modelPort,
	"xai",
	(): Models => ({
		model: keyed(
			{ XAI_API_KEY },
			development,
			(apiKey) => (id) =>
				Effect.succeed(xaiModel({ model: id, apiKey: () => apiKey })),
		),
		rate: (id) => Effect.succeed(RATES[id]),
		contractModel: () => Effect.succeed(DEFAULT_XAI_MODEL),
	}),
);
