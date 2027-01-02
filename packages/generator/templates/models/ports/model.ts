import {
	type Adapter,
	type Model,
	type ModelAnswer,
	modelContract,
	port,
	type Rate,
	type Rates,
	rates,
} from "@psytogen/flow";
import { DEVELOPMENT_MODEL, developmentModel } from "@psytogen/model";
import { nameInMetrics, recorded } from "@psytogen/runtime";
import { Effect } from "effect";
import { answering, use } from "../keys.ts";
import { rateOf } from "../rates.ts";

export interface Models {
	readonly model: (id: string) => Effect.Effect<Model<Error>>;
	readonly rate: (id: string) => Effect.Effect<Rate | undefined>;
	readonly contractModel: () => Effect.Effect<string>;
}

const contract = (adapter: Models) =>
	Effect.gen(function* () {
		const id = yield* adapter.contractModel();
		if ((yield* adapter.rate(id)) === undefined) {
			return yield* Effect.die(new Error(`it gives no rate for ${id}`));
		}
		const failures = yield* modelContract(yield* adapter.model(id));
		if (failures.length > 0) {
			return yield* Effect.die(new Error(failures.join("; ")));
		}
	});

export const modelPort = port("model", contract);

const DEVELOPMENT = Effect.succeed(developmentModel());

export const development: Models["model"] = () => DEVELOPMENT;

const saidIn = (answer: ModelAnswer): string =>
	"text" in answer ? answer.text : (answer.said?.text ?? "");

export const on = (adapter: Adapter<Models>, id: string): Model<Error> => {
	const ask = () => adapter.make().model(id);
	use(adapter, ask);
	nameInMetrics("model", [id]);
	const model = Effect.suspend(() => answering(ask));
	const bound: Model<Error> & { readonly rate: Rate } = {
		get id() {
			return answering(ask) === DEVELOPMENT ? DEVELOPMENT_MODEL : id;
		},
		get bound() {
			return answering(ask) === DEVELOPMENT
				? undefined
				: { adapter: `${adapter.port.name}.${adapter.name}`, model: id };
		},
		rate: rateOf(adapter, id),
		call: (request) =>
			recorded(
				Effect.flatMap(model, (each) => each.call(request)),
				bound,
			),
		stream: (request, emit) =>
			recorded(
				Effect.flatMap(model, (each) =>
					each.stream === undefined
						? Effect.tap(each.call(request), (answer) => {
								const said = saidIn(answer);
								return said === "" ? Effect.void : emit(said);
							})
						: each.stream(request, emit),
				),
				bound,
			),
	};
	return bound;
};

export const ratesOf = <Name extends string>(
	models: Readonly<Record<Name, Model<Error>>>,
): Rates =>
	rates(
		Object.fromEntries(
			Object.entries<Model<Error> & { readonly rate?: Rate }>(models).map(
				([name, { rate }]) => {
					if (rate === undefined) {
						throw new Error(
							`models: ${name} is bound to no adapter, so it has no rate; next: bind it by on(<adapter>, "<model id>")`,
						);
					}
					return [name, rate];
				},
			),
		),
	);
