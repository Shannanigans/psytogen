import { Context, Effect } from "effect";
import { flowBody } from "./door.js";
import { now, step } from "./flow.js";

class Model extends Context.Service<
	Model,
	{ readonly call: Effect.Effect<string> }
>()("Model") {}

const body = Effect.gen(function* () {
	const model = yield* Model;
	return yield* model.call;
});

// @ts-expect-error a flow body may not require the model service
export const refused = flowBody(body);

export const allowed = flowBody(
	step("A", Effect.succeed({ result: "answer" })),
);

export const timed = flowBody(now());
