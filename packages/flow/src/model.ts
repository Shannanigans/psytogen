import { createHash } from "node:crypto";
import { Context, Data, Effect, Predicate, Schema } from "effect";
import { oneLine } from "./describe.js";
import { PARTY_KINDS } from "./id.js";
import type { ListedTool, ObjectJsonSchema } from "./tool.js";

export type Opaque = Readonly<Record<string, unknown>>;

export const SHA256_HEX = /^[0-9a-f]{64}$/;

export const FileRef = Schema.Struct({
	sha256: Schema.String.check(Schema.isPattern(SHA256_HEX)),
	mediaType: Schema.String.check(Schema.isNonEmpty()),
	size: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type FileRef = typeof FileRef.Type;

export const SentFile = Schema.Struct({
	...FileRef.fields,
	by: Schema.TemplateLiteral([
		Schema.Literals(PARTY_KINDS),
		":",
		Schema.String,
	]),
});
export type SentFile = typeof SentFile.Type;

const Provider = Schema.optionalKey(
	Schema.Record(Schema.String, Schema.Unknown),
);

export const ModelPart = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("text"),
		text: Schema.String,
		provider: Provider,
	}),
	Schema.Struct({
		type: Schema.Literal("call"),
		id: Schema.String,
		name: Schema.String,
		input: Schema.optionalKey(Schema.Unknown),
		provider: Provider,
	}),
]);
export type ModelPart = typeof ModelPart.Type;

export const ModelMessage = Schema.Union([
	Schema.Struct({
		role: Schema.Literal("user"),
		text: Schema.String,
		files: Schema.optionalKey(Schema.Array(SentFile)),
	}),
	Schema.Struct({
		role: Schema.Literal("model"),
		parts: Schema.Array(ModelPart),
	}),
	Schema.Struct({
		role: Schema.Literal("tool"),
		results: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				name: Schema.String,
				output: Schema.optionalKey(Schema.Unknown),
			}),
		),
	}),
]);
export type ModelMessage = typeof ModelMessage.Type;

export type FilePart =
	| {
			readonly type: "file";
			readonly mediaType: string;
			readonly bytes: Uint8Array;
	  }
	| { readonly type: "text"; readonly text: string };

export type RequestMessage =
	| {
			readonly role: "user";
			readonly text: string;
			readonly files?: ReadonlyArray<FilePart>;
	  }
	| Exclude<ModelMessage, { readonly role: "user" }>;

export interface ModelRequest {
	readonly instructions?: string;
	readonly temperature?: number;
	readonly maxOutputTokens?: number;
	readonly shape?: ObjectJsonSchema;
	readonly messages: ReadonlyArray<RequestMessage>;
	readonly tools: ReadonlyArray<ListedTool>;
}

export interface ModelCall {
	readonly name: string;
	readonly input: unknown;
	readonly id?: string;
	readonly provider?: Opaque;
}

export interface Said {
	readonly text: string;
	readonly provider?: Opaque;
}

export type ModelReply =
	| { readonly text: string; readonly provider?: Opaque }
	| { readonly tool: ModelCall; readonly said?: Said }
	| { readonly tools: ReadonlyArray<ModelCall>; readonly said?: Said };

export interface Usage {
	readonly model: string;
	readonly input: number;
	readonly output: number;
	readonly cached?: number;
}

export interface Bound {
	readonly adapter: string;
	readonly model: string;
}

export type ModelAnswer = ModelReply & { readonly usage: Usage };

export class ModelUnavailable extends Data.TaggedError("ModelUnavailable")<{
	readonly reason: string;
}> {
	override get message(): string {
		return this.reason;
	}
}

export const UsageSoFar = Context.Reference<(usage: Usage) => void>(
	"@psytogen/flow/UsageSoFar",
	{ defaultValue: () => () => {} },
);

export type Link<E, N = string> = readonly [N, Model<E>];

export interface Failed<N = string> {
	readonly model: N;
	readonly failure: string;
}

export interface Answered<A, N = string> {
	readonly answer: A;
	readonly model: N;
	readonly failed: ReadonlyArray<Failed<N>>;
}

const MOST_FAILURE = 200;

const BOUNDED = new RegExp(
	`^[\\s\\S]{${MOST_FAILURE}}… \\([1-9]\\d{2,15} characters\\)$`,
);

export const boundedWords = (reason: string): string =>
	reason.length <= MOST_FAILURE || BOUNDED.test(reason)
		? reason
		: `${reason.slice(0, MOST_FAILURE)}… (${reason.length} characters)`;

export const nextAfter = (
	words: string,
	next: string,
	first?: string,
): string => {
	const shown = oneLine(boundedWords(words));
	return shown.includes("; next: ")
		? `${shown}, then ${next}`
		: `${shown}; next: ${first === undefined ? next : `${first}, then ${next}`}`;
};

const failureOf = ({ reason }: ModelUnavailable): string =>
	boundedWords(reason);

export type FileRead =
	| { readonly state: "present"; readonly bytes: Uint8Array }
	| { readonly state: "erased" };

export class FileUnread extends Data.TaggedError("FileUnread")<{
	readonly step: string;
	readonly sha256: string;
	readonly reason: string;
}> {
	override get message(): string {
		const file = SHA256_HEX.test(this.sha256)
			? this.sha256
			: boundedWords(JSON.stringify(this.sha256));
		return `ask ${this.step}: the file ${file} was not sent: ${nextAfter(this.reason, "retry the flow once the project's file store answers, or end it")}`;
	}
}

export interface FileStore {
	readonly read: (file: SentFile) => Effect.Effect<FileRead, string>;
}

export interface Model<E = never> {
	readonly id?: string;
	readonly bound?: Bound | undefined;
	readonly fallback?: ReadonlyArray<string>;
	readonly call: (request: ModelRequest) => Effect.Effect<ModelAnswer, E>;
	readonly stream?: (
		request: ModelRequest,
		emit: (text: string) => Effect.Effect<void>,
	) => Effect.Effect<ModelAnswer, E>;
}

export const SCRIPTED_USAGE: Usage = { model: "scripted", input: 0, output: 0 };

export const SCRIPTED_CHUNK = 4;

export interface ScriptedModel extends Model {
	readonly id: string;
	readonly calls: ReadonlyArray<ModelRequest>;
	readonly stream: NonNullable<Model["stream"]>;
}

export const scriptedModel = (
	script: ReadonlyArray<ModelReply & { readonly usage?: Usage }>,
	options?: { readonly id?: string },
): ScriptedModel => {
	const calls: Array<ModelRequest> = [];
	const call = (request: ModelRequest): Effect.Effect<ModelAnswer> =>
		Effect.suspend(() => {
			calls.push(request);
			const reply = script[calls.length - 1];
			return reply === undefined
				? Effect.die(
						new Error(
							`scriptedModel: call ${calls.length} is past the end of a script of ${script.length}`,
						),
					)
				: Effect.succeed({ usage: SCRIPTED_USAGE, ...reply });
		});
	return {
		id: options?.id ?? SCRIPTED_USAGE.model,
		calls,
		call,
		stream: (request, emit) =>
			Effect.gen(function* () {
				const answer = yield* call(request);
				if ("text" in answer) {
					const points = Array.from(answer.text);
					for (let at = 0; at < points.length; at += SCRIPTED_CHUNK) {
						yield* emit(points.slice(at, at + SCRIPTED_CHUNK).join(""));
					}
				}
				return answer;
			}),
	};
};

export interface EmbeddingRequest {
	readonly values: ReadonlyArray<string>;
	readonly options?: Opaque;
}

export interface EmbeddingAnswer {
	readonly vectors: ReadonlyArray<ReadonlyArray<number>>;
	readonly usage: Usage;
}

export interface EmbeddingModel<E = never> {
	readonly id: string;
	readonly dimensions: number;
	readonly bound?: Bound | undefined;
	readonly embed: (
		request: EmbeddingRequest,
	) => Effect.Effect<EmbeddingAnswer, E>;
}

export interface ScriptedEmbedder extends EmbeddingModel {
	readonly calls: ReadonlyArray<EmbeddingRequest>;
}

const scriptedVector = (value: string, dimensions: number): Array<number> => {
	const numbers: Array<number> = [];
	for (let block = 0; numbers.length < dimensions; block += 1) {
		const bytes = createHash("sha256")
			.update(`${block}:${value}`, "utf8")
			.digest();
		for (
			let at = 0;
			at < bytes.length && numbers.length < dimensions;
			at += 2
		) {
			numbers.push(bytes.readUInt16BE(at) / 32768 - 1);
		}
	}
	const norm = Math.sqrt(numbers.reduce((sum, each) => sum + each * each, 0));
	return numbers.map((each) => each / norm);
};

export const scriptedEmbedder = (
	dimensions: number,
	options?: { readonly id?: string },
): ScriptedEmbedder => {
	if (!Number.isInteger(dimensions) || dimensions < 1) {
		throw new Error(
			`scriptedEmbedder: its dimensions must be a whole number of at least 1, not ${String(dimensions)}; next: give the length of the vectors the index stores, 768 for one`,
		);
	}
	const id = options?.id ?? SCRIPTED_USAGE.model;
	const calls: Array<EmbeddingRequest> = [];
	return {
		id,
		dimensions,
		calls,
		embed: (request) =>
			Effect.sync(() => {
				calls.push(request);
				return {
					vectors: request.values.map((value) =>
						scriptedVector(value, dimensions),
					),
					usage: { model: id, input: 0, output: 0 },
				};
			}),
	};
};

export interface RouteRequest {
	readonly ask: string;
	readonly instructions?: string;
	readonly temperature?: number;
	readonly maxOutputTokens?: number;
	readonly shape?: ObjectJsonSchema;
	readonly messages: ReadonlyArray<RequestMessage>;
	readonly tools: ReadonlyArray<ListedTool>;
	readonly hint: Readonly<Record<string, string>>;
}

export type Route = (request: RouteRequest) => {
	readonly model: string;
	readonly reason: string;
};

export const fallback = <E>(
	model: Model<E>,
	...next: ReadonlyArray<string>
): Model<E> => {
	if (next.length === 0) {
		throw new Error(
			"fallback: it names no model; next: name the models that answer, in order, when this one is unavailable",
		);
	}
	const twice = next.find((name, at) => next.indexOf(name) !== at);
	if (twice !== undefined) {
		throw new Error(
			`fallback: it names ${twice} twice; next: name each model once`,
		);
	}
	if (model.fallback !== undefined) {
		throw new Error(
			`fallback: the model already falls back to ${model.fallback.join(", ")}; next: name every model it falls back to in one fallback`,
		);
	}
	return Object.defineProperties(
		{},
		{
			...Object.getOwnPropertyDescriptors(model),
			fallback: { value: next, enumerable: true },
		},
	) as Model<E>;
};

export const linksOf = <E>(
	name: string,
	model: Model<E>,
	models: Readonly<Record<string, Model<E>>>,
): ReadonlyArray<Link<E>> => [
	[name, model],
	...(model.fallback ?? []).map(
		(each): Link<E> => [each, models[each] as Model<E>],
	),
];

export const inOrder = <E, A, N = string>(
	links: ReadonlyArray<Link<E, N>>,
	each: (model: Model<E>) => Effect.Effect<A, E>,
	may: () => boolean = () => true,
): Effect.Effect<Answered<A, N>, E> => {
	const from = (
		at: number,
		failed: ReadonlyArray<Failed<N>>,
	): Effect.Effect<Answered<A, N>, E> => {
		const [name, model] = links[at] as Link<E, N>;
		return each(model).pipe(
			Effect.map((answer) => ({ answer, model: name, failed })),
			Effect.catchIf(
				(error): error is E & ModelUnavailable =>
					links.length > 1 &&
					may() &&
					Predicate.isTagged(error, "ModelUnavailable"),
				(error) => {
					const now = [...failed, { model: name, failure: failureOf(error) }];
					return at + 1 < links.length
						? from(at + 1, now)
						: Effect.fail(
								new ModelUnavailable({
									reason: `each model is unavailable: ${now.map(({ model, failure }) => `${String(model)}: ${failure}`).join("; ")}`,
								}) as E & ModelUnavailable,
							);
				},
			),
		);
	};
	return from(0, []);
};

export interface Routed<E = never> extends Model<E> {
	readonly models: Readonly<Record<string, Model<E>>>;
	readonly rule: Route;
	readonly choose: (request: RouteRequest) => {
		readonly model: string;
		readonly reason: string;
	};
}

const FIRST_MODEL = "the first model";

export const isRouted = <E>(model: Model<E>): model is Routed<E> =>
	"choose" in model && "models" in model;

export const unknownChoice = (
	where: string,
	chosen: string,
	models: Readonly<Record<string, unknown>>,
): string =>
	`${where}: the rule chose ${chosen}, which is not among its models (${Object.keys(models).join(", ")}); next: choose one of them`;

export const routed = <E>(options: {
	readonly models: Readonly<Record<string, Model<E>>>;
	readonly rule?: Route;
}): Routed<E> => {
	const { models } = options;
	const [first] = Object.keys(models);
	if (first === undefined) {
		throw new Error(
			"routed: it is given no models; next: give it at least one",
		);
	}
	for (const [name, model] of Object.entries(models)) {
		for (const next of model.fallback ?? []) {
			const problem =
				models[next] === undefined
					? `which is not among its models (${Object.keys(models).join(", ")}); next: name one of them`
					: next === name
						? "itself; next: name another of its models"
						: models[next]?.fallback !== undefined
							? `which falls back itself; next: name every model ${name} falls back to in its own fallback`
							: undefined;
			if (problem !== undefined) {
				throw new Error(`routed: ${name} falls back to ${next}, ${problem}`);
			}
		}
	}
	const rule: Route =
		options.rule ?? (() => ({ model: first, reason: FIRST_MODEL }));
	return {
		models,
		rule,
		choose: (request) => rule(request),
		call: (request) =>
			Effect.suspend(() => {
				const { model: chosen } = rule({ ...request, ask: "", hint: {} });
				const model = models[chosen];
				return model === undefined
					? Effect.die(new Error(unknownChoice("routed", chosen, models)))
					: inOrder(linksOf(chosen, model, models), (each) =>
							each.call(request),
						).pipe(Effect.map(({ answer }) => answer));
			}),
	};
};
