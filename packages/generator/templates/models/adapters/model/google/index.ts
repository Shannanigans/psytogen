import { adapter, flatRate, rates } from "@psytogen/flow";
import { DEFAULT_MODEL, googleModel } from "@psytogen/model";
import { Effect } from "effect";
import { GOOGLE_GENERATIVE_AI_API_KEY } from "../../../../env/env.ts";
import { keyed } from "../../../keys.ts";
import { development, type Models, modelPort } from "../../../ports/model.ts";

const RATES = rates({
	"gemini-3.1-flash-lite": flatRate({
		input: 0.25,
		output: 1.5,
		cachedInput: 0.025,
	}),
	"gemini-3.5-flash-lite": flatRate({
		input: 0.3,
		output: 2.5,
		cachedInput: 0.03,
	}),
	"gemini-2.5-flash-lite": flatRate({
		input: 0.1,
		output: 0.4,
		cachedInput: 0.01,
	}),
	"gemini-2.5-flash": flatRate({ input: 0.3, output: 2.5, cachedInput: 0.03 }),
	"gemini-3-flash-preview": flatRate({
		input: 0.5,
		output: 3,
		cachedInput: 0.05,
	}),
});

export const google = adapter(
	modelPort,
	"google",
	(): Models => ({
		model: keyed(
			{ GOOGLE_GENERATIVE_AI_API_KEY },
			development,
			(apiKey) => (id) =>
				Effect.succeed(googleModel({ model: id, apiKey: () => apiKey })),
		),
		rate: (id) => Effect.succeed(RATES[id]),
		contractModel: () => Effect.succeed(DEFAULT_MODEL),
	}),
);
