import { flow, step } from "@psytogen/flow";

type Deps = { index: { search: (query: string) => unknown } };

export const definition = (deps: Deps) =>
	flow("Document.relay", function* (input: { query: string }) {
		yield* step("retrieve", () => deps.index.search(input.query));
	});
