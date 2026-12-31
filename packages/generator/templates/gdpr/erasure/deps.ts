import type { Duration } from "effect";
// psytogen:deps-imports

export interface Deps {
	/** How long a request to be erased waits, free to be called off; keep it well within a month. */
	readonly waiting: Duration.Input;
	readonly every: Duration.Input;
	// psytogen:deps
}

export const deps: Deps = {
	waiting: "14 days",
	every: "1 hour",
	// psytogen:deps-values
};

export const testDeps = (given: Partial<Deps> = {}): Deps => ({
	waiting: "0 millis",
	every: "1 millis",
	// psytogen:test-deps
	...given,
});
