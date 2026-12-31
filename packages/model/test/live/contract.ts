import type { Model, ModelAnswer } from "@psytogen/flow";
import { modelContract } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import { expect, it } from "vitest";

export function keyIn(variable: string): () => Redacted.Redacted<string> {
	const key = process.env[variable];
	if (key === undefined || key === "") {
		throw new Error(
			`pnpm test:live needs ${variable} in the shell; it is not set, so the live contract was not run`,
		);
	}
	return () => Redacted.make(key);
}

const TIMEOUT = 60_000;

const LONG =
	"Write the numbers from one to one hundred in words, separated by spaces.";

const streamOf = <E>(model: Model<E>): NonNullable<Model<E>["stream"]> => {
	if (model.stream === undefined) {
		throw new Error("the adapter has no stream");
	}
	return model.stream;
};

export function holdsTheContract<E>(inner: Model<E>): void {
	it(
		`${inner.id} passes the model contract, each answer's usage above zero`,
		async () => {
			const answers: Array<ModelAnswer> = [];
			const recording: Model<unknown> = {
				call: (request) =>
					inner.call(request).pipe(
						Effect.tap((answered) =>
							Effect.sync(() => {
								answers.push(answered);
								console.log(`usage: ${JSON.stringify(answered.usage)}`);
							}),
						),
					),
				stream: (request, emit) => {
					const deltas: Array<string> = [];
					return streamOf(inner)(request, (text) =>
						Effect.sync(() => {
							deltas.push(text);
						}).pipe(Effect.andThen(emit(text))),
					).pipe(
						Effect.tap((answered) =>
							Effect.sync(() => {
								answers.push(answered);
								console.log(
									`stream usage: ${JSON.stringify(answered.usage)}, deltas: ${deltas.length}`,
								);
							}),
						),
					);
				},
			};
			expect(await Effect.runPromise(modelContract(recording))).toEqual([]);
			expect(answers).toHaveLength(12);
			for (const answered of answers) {
				expect(answered.usage.input).toBeGreaterThan(0);
				expect(answered.usage.output).toBeGreaterThan(0);
			}
		},
		TIMEOUT,
	);

	it(
		`${inner.id} streams a long answer in at least two deltas whose join equals its text`,
		async () => {
			const deltas: Array<string> = [];
			const answered = await Effect.runPromise(
				streamOf(inner)(
					{ messages: [{ role: "user", text: LONG }], tools: [] },
					(text) =>
						Effect.sync(() => {
							deltas.push(text);
						}),
				),
			);
			const text = "text" in answered ? answered.text : undefined;
			console.log(
				`long stream: deltas ${deltas.length}, joined ${deltas.join("").length} characters, text ${text?.length} characters, join equal: ${deltas.join("") === text}, usage: ${JSON.stringify(answered.usage)}`,
			);
			expect(text).toBeDefined();
			expect(deltas.length).toBeGreaterThanOrEqual(2);
			expect(deltas.join("")).toBe(text);
		},
		TIMEOUT,
	);
}
