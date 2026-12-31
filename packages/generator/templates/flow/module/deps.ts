// Each value is built at import, never from the store: the worker checks the
// flows before the store exists.

import type { Duration } from "effect";
// psytogen:deps-imports

export interface Deps {
	readonly pause: Duration.Input;
	// psytogen:deps
}

export const deps: Deps = {
	pause: "1 second",
	// psytogen:deps-values
};

export const testDeps = (given: Partial<Deps> = {}): Deps => ({
	pause: "1 millis",
	// psytogen:test-deps
	...given,
});
