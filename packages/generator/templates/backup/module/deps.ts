import { Duration } from "effect";
// psytogen:deps-imports

export interface Deps {
	readonly rest: (millis: number) => Duration.Input;
	// psytogen:deps
}

export const deps: Deps = {
	rest: Duration.millis,
	// psytogen:deps-values
};

export const testDeps = (given: Partial<Deps> = {}): Deps => ({
	rest: () => "1 millis",
	// psytogen:test-deps
	...given,
});
