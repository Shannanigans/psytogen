// Each value is built at import, never from the store: the worker checks the
// flows before the store exists.

import { type Model, scriptedModel } from "@psytogen/flow";
import type { Duration } from "effect";
import {
	MODELS,
	type ModelName,
	withTestModel,
} from "../../providers/models/models.ts";
import { declaredPages } from "../../providers/pages/declared.ts";
// psytogen:deps-imports

export interface Deps {
	readonly pause: Duration.Input;
	readonly models: Readonly<Record<ModelName, Model<Error>>>;
	readonly pages: typeof declaredPages;
	// psytogen:deps
}

export const deps: Deps = {
	pause: "1 second",
	models: MODELS,
	pages: declaredPages,
	// psytogen:deps-values
};

export const testDeps = (given: Partial<Deps> = {}): Deps => ({
	pause: "1 millis",
	models: withTestModel(scriptedModel([])),
	pages: new Map(),
	// psytogen:test-deps
	...given,
});
