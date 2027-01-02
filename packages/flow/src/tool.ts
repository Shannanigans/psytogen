import { createHash } from "node:crypto";
import type { Duration } from "effect";
import { Context, Data, Effect, Schema } from "effect";
import {
	type Cost,
	creditsIn,
	flowSpent,
	stepSpent,
	summed,
	tokens,
} from "./cost.js";
import type { Billed, Engine, From } from "./door.js";
import {
	Bill,
	calledAt,
	Files,
	FlowContext,
	unitOfWork,
	Writes,
} from "./door.js";
import type {
	Flow,
	Recorded,
	RepeatedStep,
	StepAnswer,
	StepCost,
	StepRefused,
	Whose,
} from "./flow.js";
import {
	answeringStep,
	askedOver,
	DefinitionDiffers,
	find,
	GivenGrants,
	nameFor,
	requestFact,
	Spent,
	stepAs,
} from "./flow.js";
import { agentAt, personIn, userOf } from "./id.js";
import { type JournalFact, LOST } from "./lifecycle.js";
import { notifyRequest, openRequest } from "./messages.js";
import type {
	FilePart,
	Link,
	Model,
	ModelAnswer,
	ModelCall,
	ModelMessage,
	ModelPart,
	ModelRequest,
	Opaque,
	RequestMessage,
	Said,
	Usage,
} from "./model.js";
import {
	FileUnread,
	inOrder,
	isRouted,
	linksOf,
	SHA256_HEX,
	UsageSoFar,
	unknownChoice,
} from "./model.js";
import { Progress } from "./progress.js";
import { costedAt, credible, priceOf, type Rate, type Rates } from "./rate.js";
import {
	REQUEST_MOVES,
	REQUEST_SAID,
	type RequestCall,
	type RequestOpened,
	requestIdsOf,
	requestOf,
} from "./request.js";
import {
	type Fixed,
	KEY_SEPARATOR,
	type Keyed,
	POSITION_SEPARATOR,
	RUN_SEPARATOR,
} from "./separators.js";
import {
	issueList,
	type Staged,
	type StaleWrite,
	type StoreError,
} from "./store.js";

export interface Tool<A, O = unknown, E = unknown, R extends Writes = never> {
	readonly name: string;
	readonly description: string;
	readonly input: Schema.Codec<A, unknown, never, never>;
	readonly approval?: boolean;
	run(input: A): Effect.Effect<O, E, R>;
}

export type AnyTool = Tool<unknown, unknown, unknown, Writes>;

export interface ObjectJsonSchema {
	readonly type: "object";
	readonly [keyword: string]: unknown;
}

export interface McpTool {
	readonly name: string;
	readonly description: string;
	readonly inputSchema: ObjectJsonSchema;
}

/** Effect 4.0.5 writes `Schema.Struct({})` as `{"not":{"type":"null"}}`, with no `type`, which MCP refuses. */
const jsonSchemaOf = (
	input: Schema.Codec<unknown, unknown, never, never>,
): { readonly type?: unknown; readonly [keyword: string]: unknown } => {
	const document = Schema.toJsonSchemaDocument(input);
	const fields = (input as { readonly fields?: unknown }).fields;
	const { not, ...rest } = document.schema as {
		readonly not?: unknown;
		readonly [keyword: string]: unknown;
	};
	const empty =
		typeof fields === "object" &&
		fields !== null &&
		Object.keys(fields).length === 0 &&
		not !== undefined;
	const schema = empty
		? { ...rest, type: "object", properties: {}, additionalProperties: true }
		: { ...document.schema };
	return Object.keys(document.definitions).length > 0
		? { ...schema, $defs: document.definitions }
		: schema;
};

const objectProblem = (
	label: string,
	what: string,
	schema: { readonly type?: unknown },
): string | undefined =>
	schema.type === "object"
		? undefined
		: `${label}: its ${what} must describe an object, not ${JSON.stringify(schema.type)}; next: give it a Schema.Struct`;

const TOOL_LIMIT = 4000;

export const tool = <A, O, E, R extends Writes = never>(
	definition: Tool<A, O, E, R>,
): Tool<A, O, E, R> => {
	const approval: unknown = definition.approval;
	if ("approval" in definition && approval !== true && approval !== false) {
		throw new Error(
			`tool ${definition.name}: its approval must be true, false or absent, not ${JSON.stringify(approval) ?? String(approval)}; next: true for a person to approve each call, false to write on its own, or none`,
		);
	}
	const notObject = objectProblem(
		`tool ${definition.name}`,
		"input",
		jsonSchemaOf(definition.input),
	);
	if (notObject !== undefined) throw new Error(notObject);
	const size = JSON.stringify(mcpEntry(definition as AnyTool)).length;
	if (size >= TOOL_LIMIT) {
		throw new Error(
			`tool ${definition.name}: its description and schema are ${size} characters as MCP lists them, and must be under ${TOOL_LIMIT}; next: shorten its description or its input`,
		);
	}
	return definition;
};

const mcpEntry = (each: AnyTool): McpTool => ({
	name: each.name,
	description: each.description,
	inputSchema: jsonSchemaOf(each.input) as ObjectJsonSchema,
});

export const toMcp = (tools: ReadonlyArray<AnyTool>): Array<McpTool> =>
	tools.map(mcpEntry);

export interface ListedTool {
	readonly name: string;
	readonly description: string;
	readonly inputSchema?: ObjectJsonSchema;
}

export const shortLine = (description: string): string =>
	/^[\s\S]*?[.!?](?=\s|$)/.exec(description)?.[0] ??
	description.split("\n")[0] ??
	description;

export class Unavailable implements Refusal {
	readonly _tag = "Unavailable";
	constructor(
		readonly reason: string,
		readonly next: string,
	) {}
}

export class AnswerMisfit extends Data.TaggedError("AnswerMisfit")<{
	readonly step: string;
	readonly issues: string;
	readonly cost: StepCost;
}> {
	override get message(): string {
		return `ask ${this.step}: the answer of ${this.cost.answered} does not read by its shape: ${this.issues}; the call used ${this.cost.input} input and ${this.cost.output} output tokens; next: the flow's next run asks again; if the model keeps missing it, say the shape in the instructions or loosen it`;
	}
}

export class AnswerUnread extends Data.TaggedError("AnswerUnread")<{
	readonly step: string;
	readonly issues: string;
}> {
	override get message(): string {
		return `ask ${this.step}: its recorded answer does not read by its shape: ${this.issues}; next: give the ask a shape that reads it and signal retry, or end the flow`;
	}
}

const MOST_GIVEN = 40;

const MOST_ISSUES = 3;

const givenText = (value: unknown): string => {
	const text = JSON.stringify(value) ?? String(value);
	return text.length <= MOST_GIVEN
		? text
		: `${text.slice(0, MOST_GIVEN)}… (${text.length} characters)`;
};

const valueAt = (value: unknown, at: ReadonlyArray<PropertyKey>): unknown =>
	at.reduce<unknown>(
		(into, key) =>
			typeof into === "object" && into !== null
				? (into as Readonly<Record<PropertyKey, unknown>>)[key]
				: undefined,
		value,
	);

const readAnswer = <S>(
	shape: Schema.Codec<S, unknown, never, never>,
	text: string,
): { readonly value: S } | { readonly issues: string } => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return { issues: `it is not JSON, given ${givenText(text)}` };
	}
	const read = Schema.decodeUnknownResult(shape, { errors: "all" })(parsed);
	if (read._tag === "Success") return { value: read.success };
	const issues = issueList(read.failure.issue);
	const named = issues.slice(0, MOST_ISSUES).map(({ at, text }) => {
		const given = valueAt(parsed, at);
		return given === undefined ? text : `${text}, given ${givenText(given)}`;
	});
	const more = issues.length - named.length;
	return {
		issues:
			more > 0 ? `${named.join("; ")}; and ${more} more` : named.join("; "),
	};
};

export const unavailable = (reason: string, next: string): Unavailable => {
	if (next.trim() === "") {
		throw new Error(
			"unavailable: its next is empty; next: say what the model should do instead",
		);
	}
	return new Unavailable(reason, next);
};

export class Answered<O> {
	readonly _tag = "Answered";
	constructor(
		readonly output: O,
		readonly reads?: ReadonlyArray<string>,
		readonly cost?: StepCost,
	) {}
}

const COST_NAMES = ["model", "reason", "answered"] as const;

const COST_COUNTS = ["input", "output"] as const;

export const costMissing = (cost: unknown): string | undefined => {
	const held = (typeof cost === "object" && cost !== null ? cost : {}) as {
		readonly [key: string]: unknown;
	};
	return (
		COST_NAMES.find(
			(key) => typeof held[key] !== "string" || held[key] === "",
		) ?? COST_COUNTS.find((key) => typeof held[key] !== "number")
	);
};

export const answered = <O>(
	output: O,
	beside: {
		readonly reads?: ReadonlyArray<string>;
		readonly cost?: StepCost;
	} = {},
): Answered<O> => {
	if (output instanceof Answered) {
		throw new Error(
			"answered: its output is already answered; next: answer the tool's output once",
		);
	}
	const { reads, cost } = beside;
	if (
		reads !== undefined &&
		(!Array.isArray(reads) ||
			reads.some((id) => typeof id !== "string" || id === ""))
	) {
		throw new Error(
			`answered: its reads must be entity ids, each a non-empty string, not ${JSON.stringify(reads)}; next: name each entity the run read by its id`,
		);
	}
	if (cost !== undefined) {
		const missing = costMissing(cost);
		if (missing !== undefined) {
			throw new Error(
				`answered: its cost has no ${missing}; next: give model, reason and answered as strings and input and output as numbers, as StepCost holds them`,
			);
		}
	}
	return new Answered(output, reads, cost);
};

const DESCRIBE = "describe";

const DESCRIBE_DESCRIPTION =
	'Gives one offered tool\'s full description and input schema, by its name. Call it as {"name": "<tool>"} before calling a tool whose input you do not know.';

const describeOf = (listed: () => ReadonlyArray<AnyTool>): AnyTool =>
	tool({
		name: DESCRIBE,
		description: DESCRIBE_DESCRIPTION,
		input: Schema.Struct({ name: Schema.String }),
		run: ({ name }) => {
			const named = listed().find((each) => each.name === name);
			return named === undefined
				? Effect.die(new Error(`describe: no tool named ${name} is offered`))
				: Effect.succeed(mcpEntry(named));
		},
	}) as AnyTool;

const OfferedTools = Context.Reference<ReadonlyArray<AnyTool> | undefined>(
	"@psytogen/flow/OfferedTools",
	{ defaultValue: () => undefined },
);

export const ChoiceMarked = Context.Reference<boolean | undefined>(
	"@psytogen/flow/ChoiceMarked",
	{ defaultValue: () => undefined },
);

const namesFirst = new WeakMap<
	ReadonlyArray<AnyTool>,
	ReadonlyArray<AnyTool>
>();

const listedOf = (
	offered: ReadonlyArray<AnyTool> | undefined,
	form: "names" | "full",
): ReadonlyArray<AnyTool> => {
	if (offered === undefined) return [];
	if (form === "full") return offered;
	const known = namesFirst.get(offered);
	if (known !== undefined) return known;
	const listed: ReadonlyArray<AnyTool> = [...offered, describeOf(() => listed)];
	namesFirst.set(offered, listed);
	return listed;
};

export interface OfferedFlow<I, A, E> extends Flow<I, A, E> {
	readonly tools: ReadonlyArray<AnyTool>;
	readonly listing?: "names" | "full";
}

const cutTo = (
	listed: ReadonlyArray<AnyTool>,
	from: From | undefined,
	cut: ReadonlyArray<string> | undefined,
): ReadonlyArray<AnyTool> => {
	const names =
		from?.tools === undefined || from.tools.length === 0
			? undefined
			: from.tools;
	if (names === undefined && cut === undefined) return listed;
	return listed.filter(
		(each) =>
			each.name === DESCRIBE ||
			((names === undefined || names.includes(each.name)) &&
				(cut === undefined || cut.includes(each.name))),
	);
};

export const fromLine = (from: From): string =>
	`The person is looking at ${from.page}${from.entity === undefined ? "" : `, entity ${from.entity}`}.`;

const namesOf = (tools: ReadonlyArray<AnyTool>): string =>
	tools.length === 0 ? "(none)" : tools.map((each) => each.name).join(", ");

export const offer = <I, A, E>(
	definition: Flow<I, A, E>,
	tools: ReadonlyArray<AnyTool>,
	options?: { readonly listing?: "names" | "full" | undefined },
): OfferedFlow<I, A, E> => {
	if ("rates" in definition) {
		throw new Error(
			`offer ${definition.name}: the flow is already priced, and a flow is offered before it is priced, one order for every flow; next: offer it first, then price it: priced(offer(flow, tools), { rates, budget })`,
		);
	}
	if ("tools" in definition) {
		throw new Error(
			`offer ${definition.name}: the flow is already offered its tools (${namesOf((definition as OfferedFlow<I, A, E>).tools)}); next: give every tool to its one offer`,
		);
	}
	const listing = options?.listing;
	const given: unknown = listing;
	if (given !== undefined && given !== "names" && given !== "full") {
		throw new Error(
			`offer ${definition.name}: its listing must be "names" or "full", not ${JSON.stringify(given) ?? String(given)}; next: leave it out to list names first, or give "full"`,
		);
	}
	const names = new Set<string>();
	for (const each of tools) {
		if (each.name === DESCRIBE) {
			throw new Error(
				`offer ${definition.name}: ${DESCRIBE} is the package's tool, offered to every flow; next: give your tool another name`,
			);
		}
		if (names.has(each.name)) {
			throw new Error(
				`offer ${definition.name}: two tools named ${each.name}; next: give each tool its own name`,
			);
		}
		names.add(each.name);
	}
	const offered: ReadonlyArray<AnyTool> = [...tools];
	return {
		...definition,
		tools,
		...(listing === undefined ? {} : { listing }),
		body: (input) =>
			definition.body(input).pipe(Effect.provideService(OfferedTools, offered)),
	};
};

interface PricingOf {
	readonly rates: Rates;
	readonly budget?: number;
}

const Pricing = Context.Reference<PricingOf | undefined>(
	"@psytogen/flow/Pricing",
	{ defaultValue: () => undefined },
);

export type PricedFlow<I, A, E> = Flow<I, A, E> & {
	readonly rates: Rates;
	readonly budget?: number;
};

export const priced = <D extends Flow<never, unknown, unknown>>(
	definition: D,
	options: { readonly rates: Rates; readonly budget?: number | undefined },
): D & PricedFlow<FlowInput<D>, FlowResult<D>, FlowError<D>> => {
	if ("rates" in definition) {
		throw new Error(
			`priced ${definition.name}: the flow is already priced; next: give its rates and budget to its one priced`,
		);
	}
	const { budget } = options;
	if (budget !== undefined && !credible(budget)) {
		throw new Error(
			`priced ${definition.name}: its budget must be a finite number of credits of at least 0, not ${String(budget)}; next: give a budget of 0 or more`,
		);
	}
	const pricing: PricingOf =
		budget === undefined
			? { rates: options.rates }
			: { rates: options.rates, budget };
	const inner = definition as unknown as Flow<
		FlowInput<D>,
		FlowResult<D>,
		FlowError<D>
	>;
	return {
		...definition,
		...pricing,
		body: (input: FlowInput<D>) =>
			inner.body(input).pipe(Effect.provideService(Pricing, pricing)),
	};
};

type FlowInput<D> = D extends Flow<infer I, unknown, unknown> ? I : never;
type FlowResult<D> = D extends Flow<never, infer A, unknown> ? A : never;
type FlowError<D> = D extends Flow<never, unknown, infer E> ? E : never;

interface CallKeys {
	readonly id: string;
	readonly provider?: Opaque;
}

interface CallOf {
	readonly name: string;
	readonly input: unknown;
	readonly id: string;
	readonly provider?: Opaque;
}

export type ChosenCall =
	| (CallOf & { readonly refused?: undefined; readonly approval?: boolean })
	| (CallOf & { readonly refused: string; readonly next: string });

const needsGrant = (call: {
	readonly approval?: unknown;
	readonly refused?: unknown;
}): boolean => call.approval === true && call.refused === undefined;

export const unapprovedRefusal = (
	name: string,
	which: "writes" | "sends",
): { readonly reason: string; readonly next: string } =>
	which === "writes"
		? {
				reason: `${name} writes, and its write lands only once a person approves it or its definition says approval: false`,
				next: "tell the person; it needs their approval",
			}
		: {
				reason: `${name} sends outside the project, and its send is made only once a person approves it or its definition says approval: false`,
				next: "tell the person; it needs their approval",
			};

export type CallAnswer =
	| ({
			readonly type: "tool_refused";
			readonly name: string;
			readonly reason: string;
			readonly next: string;
			readonly input?: unknown;
	  } & CallKeys)
	| ({
			readonly type: "tool_called";
			readonly name: string;
			readonly input: unknown;
			readonly output: unknown;
	  } & CallKeys)
	| ({
			readonly type: "tool_requested";
			readonly name: string;
			readonly input: unknown;
			readonly request: string;
			readonly notified?: ReadonlyArray<string>;
			readonly forMayAnswer?: boolean;
			readonly for?: string;
	  } & CallKeys)
	| ({
			readonly type: "tool_unavailable";
			readonly name: string;
			readonly reason: string;
			readonly next: string;
			readonly input?: unknown;
	  } & CallKeys);

interface SaidKey {
	readonly said?: Said;
}

export type AskAnswer =
	| {
			readonly type: "model_answered";
			readonly text: string;
			readonly provider?: Opaque;
	  }
	| ({
			readonly type: "tool_chosen";
			readonly name: string;
			readonly input: unknown;
			readonly approval?: boolean;
	  } & CallKeys &
			SaidKey)
	| ({
			readonly type: "tools_chosen";
			readonly calls: ReadonlyArray<ChosenCall>;
	  } & SaidKey)
	| (CallAnswer & SaidKey)
	| ({
			readonly type: "tools_called";
			readonly calls: ReadonlyArray<CallAnswer>;
	  } & SaidKey)
	| {
			readonly type: "ask_refused";
			readonly reason: "budget";
			readonly spent: number;
			readonly budget: number;
			readonly next: string;
	  }
	| {
			readonly type: "ask_refused";
			readonly reason: "unpriced";
			readonly model: string;
			readonly next: string;
	  };

interface AskBase<T extends AnyTool, S = never> extends Keyed {
	readonly instructions?: string | undefined;
	readonly tools?: ReadonlyArray<T> | undefined;
	readonly hint?: Readonly<Record<string, string>>;
	readonly timeout?: Duration.Input | undefined;
	readonly temperature?: number | undefined;
	readonly maxOutputTokens?: number | undefined;
	readonly refuse?: ((tool: string) => Refusal | undefined) | undefined;
	readonly request?: AskRequest | undefined;
	readonly budget?:
		| { readonly spent: number; readonly most: number | undefined }
		| undefined;
	readonly shape?: Schema.Codec<S, unknown, never, never> | undefined;
	readonly whose?: Whose | undefined;
}

export type RefusalKind =
	| "forbidden"
	| "not found"
	| "conflict"
	| "invalid"
	| "unavailable";

export interface Refusal {
	readonly reason: string;
	readonly next: string;
	readonly kind?: RefusalKind | undefined;
}

export interface RequestedCall {
	readonly name: string;
	readonly input: unknown;
	readonly id: string;
	readonly said?: string | undefined;
}

export type RequestAsked =
	| (Omit<RequestOpened, "call"> & {
			readonly call?: RequestCall | undefined;
			readonly notify: ReadonlyArray<`user:${string}`>;
			readonly forMayAnswer?: boolean | undefined;
	  })
	| {
			readonly request: string;
			readonly notify: ReadonlyArray<`user:${string}`>;
	  };

export type AskRequest = (
	call: RequestedCall,
) => Effect.Effect<RequestAsked, Refusal, FlowContext>;

export const askProblem = (
	label: string,
	settings: {
		readonly temperature?: number | undefined;
		readonly maxOutputTokens?: number | undefined;
		readonly budget?: AskBase<AnyTool, unknown>["budget"];
		readonly turns?: number;
	},
): string | undefined => {
	const { temperature, maxOutputTokens, budget, turns } = settings;
	if ("turns" in settings && !(Number.isInteger(turns) && Number(turns) >= 1)) {
		return `${label}: turns must be a whole number of at least 1, not ${String(turns)}; next: say the most it may take`;
	}
	if (
		temperature !== undefined &&
		!(
			typeof temperature === "number" &&
			Number.isFinite(temperature) &&
			temperature >= 0
		)
	) {
		return `${label}: temperature must be a finite number of at least 0, not ${String(temperature)}; next: give the sampling temperature, or leave it out for the provider's default`;
	}
	if (
		maxOutputTokens !== undefined &&
		!(Number.isInteger(maxOutputTokens) && maxOutputTokens >= 1)
	) {
		return `${label}: maxOutputTokens must be a whole number of at least 1, not ${String(maxOutputTokens)}; next: give the most tokens the reply may hold, or leave it out for the provider's default`;
	}
	if (budget === undefined) return undefined;
	if (!credible(budget.spent)) {
		return `${label}: its budget's spent must be a finite number of credits of at least 0, not ${String(budget.spent)}; next: give what earlier segments spent, or 0`;
	}
	if (budget.most !== undefined && !credible(budget.most)) {
		return `${label}: its budget's most must be a finite number of credits of at least 0, or undefined for none, not ${String(budget.most)}; next: give a most of 0 or more`;
	}
	return undefined;
};

export type AskOptions<T extends AnyTool, S = never> = AskBase<T, S> &
	(
		| { readonly prompt: string; readonly messages?: never }
		| {
				readonly messages: ReadonlyArray<ModelMessage>;
				readonly prompt?: never;
		  }
	);

const messagesOf = <T extends AnyTool, S>(
	options: AskOptions<T, S>,
): ReadonlyArray<ModelMessage> =>
	options.messages === undefined
		? [{ role: "user", text: options.prompt }]
		: options.messages;

export const ERASED_FILE = "[a file that has been erased]";

const sentMessages = (
	step: string,
	messages: ReadonlyArray<ModelMessage>,
): Effect.Effect<
	{
		readonly messages: ReadonlyArray<RequestMessage>;
		readonly erased: ReadonlyArray<string>;
	},
	FileUnread
> =>
	Effect.gen(function* () {
		const named = (message: ModelMessage) =>
			message.role === "user" && (message.files?.length ?? 0) > 0;
		if (!messages.some(named)) {
			return {
				messages: messages as ReadonlyArray<RequestMessage>,
				erased: [],
			};
		}
		const files = yield* Files;
		if (files === undefined) {
			return yield* Effect.die(
				new Error(
					`ask ${step}: its messages name a file, and no Files is in force to read it; next: give runFlow or runWorker the project's files`,
				),
			);
		}
		const erased: Array<string> = [];
		const sent: Array<RequestMessage> = [];
		for (const message of messages) {
			if (message.role !== "user" || !named(message)) {
				sent.push(message as RequestMessage);
				continue;
			}
			const parts: Array<FilePart> = [];
			for (const file of message.files ?? []) {
				if (!SHA256_HEX.test(file.sha256)) {
					return yield* Effect.fail(
						new FileUnread({
							step,
							sha256: file.sha256,
							reason: "its hash is no SHA-256 in lowercase hex",
						}),
					);
				}
				const read = yield* files
					.read(file)
					.pipe(
						Effect.mapError(
							(reason) => new FileUnread({ step, sha256: file.sha256, reason }),
						),
					);
				if (read.state === "erased") {
					parts.push({ type: "text", text: ERASED_FILE });
					if (!erased.includes(file.sha256)) erased.push(file.sha256);
					continue;
				}
				const hash = createHash("sha256").update(read.bytes).digest("hex");
				if (hash !== file.sha256) {
					return yield* Effect.fail(
						new FileUnread({
							step,
							sha256: file.sha256,
							reason: `its bytes hash to ${hash}`,
						}),
					);
				}
				parts.push({
					type: "file",
					mediaType: file.mediaType,
					bytes: read.bytes,
				});
			}
			sent.push({ role: "user", text: message.text, files: parts });
		}
		return { messages: sent, erased };
	});

const NOT_OFFERED = "not offered";

const NOTHING_LISTED = { listed: [], form: "names" } as const;

const offeredNext = (listed: ReadonlyArray<AnyTool>): string =>
	`offered: ${namesOf(listed)}`;

const schemaNext = (name: string): string =>
	`call ${DESCRIBE} with ${JSON.stringify({ name })} for its schema`;

const listedSchemaNext = (name: string): string =>
	`call ${name} again with an input its listed schema admits`;

const budgetNext = (spent: number, budget: number): string =>
	`the flow has spent ${spent} of its budget of ${budget} credits; next: end the flow, or run it under a larger budget`;

const ownBudgetNext = (spent: number, budget: number): string =>
	`the ask's own budget of ${budget} credits has spent ${spent}; next: end the flow, or give the ask a larger budget`;

const unpricedNext = (model: string): string =>
	`add ${model} to the flow's rates, or route to a priced model`;

const uncountedNext = (model: string): string =>
	`a call of ${model} the budget counts is recorded with no price; mend the rate its adapter gives and run psytogen reprice`;

const NONE_USED = { input: 0, output: 0 };

const ONE_MODEL = "the one model given";

export interface Spend {
	readonly calls: number;
	readonly unpriced: number;
	readonly credits: number;
	readonly input: number;
	readonly output: number;
}

export interface StepsCost extends Spend {
	readonly models: ReadonlyArray<Spend & { readonly model: string }>;
}

export const spendOf = (spends: ReadonlyArray<Spend>): Spend => {
	const added = (of: Exclude<keyof Spend, "credits">): number =>
		spends.reduce((sum, each) => sum + each[of], 0);
	return {
		calls: added("calls"),
		unpriced: added("unpriced"),
		credits: summed(spends.map(({ credits }) => credits)),
		input: added("input"),
		output: added("output"),
	};
};

export const costOfModels = (
	spends: ReadonlyArray<Spend & { readonly model: string }>,
): StepsCost => {
	const models = Map.groupBy(spends, ({ model }) => model);
	return {
		...spendOf(spends),
		models: [...models.keys()]
			.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
			.map((model) => ({ model, ...spendOf(models.get(model) ?? []) })),
	};
};

export const costOfSteps = (
	steps: ReadonlyArray<{ readonly cost: unknown }>,
): StepsCost =>
	costOfModels(
		steps.flatMap(({ cost: given }) => {
			if (typeof given !== "object" || given === null) return [];
			const cost = given as Cost;
			const credits = creditsIn(cost);
			return [
				{
					model: String(cost.model),
					calls: 1,
					unpriced: credits === undefined ? 1 : 0,
					credits: credits ?? 0,
					input: tokens(cost.input),
					output: tokens(cost.output),
				},
			];
		}),
	);

const lastInstructions = (
	facts: ReadonlyArray<JournalFact>,
): string | undefined => {
	const last = facts.findLast(
		(fact) =>
			fact.kind === "step_completed" &&
			(typeof fact.payload.instructions === "string" ||
				fact.payload.instructions === null),
	)?.payload.instructions;
	return typeof last === "string" ? last : undefined;
};

const recordedApproval = (
	listed: ReadonlyArray<AnyTool>,
	name: string,
): boolean | undefined => {
	const approval = listed.find((each) => each.name === name)?.approval;
	return approval === true || approval === false ? approval : undefined;
};

type RunFailure<T> = T extends {
	run(input: never): Effect.Effect<unknown, infer E, never>;
}
	? E
	: never;

export const ask = <ME, const N, T extends AnyTool = never, S = never>(
	name: Fixed<N>,
	model: Model<ME>,
	options: AskOptions<T, S>,
): Asked<Shaped<AskReturned, S>, ME, T, S> =>
	Effect.flatMap(nameFor("ask", name, options), (step) =>
		askAs(step, model, options),
	);

const askAs = <ME, T extends AnyTool, S>(
	name: string,
	model: Model<ME>,
	options: AskOptions<T, S>,
): Asked<Shaped<AskReturned, S>, ME, T, S> =>
	Effect.gen(function* () {
		const pricing = yield* Pricing;
		const own = options.budget;
		const problem =
			askProblem(`ask ${name}`, options) ??
			(own !== undefined && pricing === undefined
				? `ask ${name}: it is given a budget of its own in a flow not priced, which counts nothing it spends; next: price the flow, or give the ask no budget`
				: undefined);
		if (problem !== undefined) return yield* Effect.die(new Error(problem));
		const { shape } = options;
		const shaped = shape === undefined ? undefined : jsonSchemaOf(shape);
		const notObject =
			shaped === undefined
				? undefined
				: objectProblem(`ask ${name}`, "shape", shaped);
		if (notObject !== undefined) {
			return yield* Effect.die(new Error(notObject));
		}
		if (!isRouted(model) && model.fallback !== undefined) {
			return yield* Effect.die(
				new Error(
					`ask ${name}: its model falls back to ${model.fallback.join(", ")}, names only a routed model's models hold; next: route it with those models`,
				),
			);
		}
		const marked = options.tools?.find((each) => each.approval === true);
		if (marked !== undefined && options.request === undefined) {
			return yield* Effect.die(
				new DefinitionDiffers({
					step: name,
					tool: marked.name,
					reason: "no request",
				}),
			);
		}
		const { listed, form } =
			options.tools === undefined
				? NOTHING_LISTED
				: yield* listing(`ask ${name}`, "the ask", options.tools);
		const sink = yield* Progress;
		const budget = own === undefined ? pricing?.budget : own.most;
		const exhausted = Effect.map(FlowContext, ({ journal: { facts } }) => {
			if (budget === undefined) return undefined;
			const counted =
				own === undefined
					? flowSpent(facts)
					: stepSpent(facts, name, own.spent);
			const { spent, unpriced } = counted;
			if (spent >= budget) return { spent, budget };
			return unpriced === undefined ? undefined : { spent, budget, unpriced };
		});
		const calling = Effect.gen(function* () {
			const over = yield* exhausted;
			if (over !== undefined) {
				const { id } = yield* FlowContext;
				if (agentAt(id) !== undefined) {
					return yield* Effect.fail(new Spent({ step: name, ...over }));
				}
				if ("unpriced" in over) {
					return {
						result: {
							type: "ask_refused",
							reason: "unpriced",
							model: over.unpriced,
							next: uncountedNext(over.unpriced),
						} as AskAnswer,
					};
				}
				return {
					result: {
						type: "ask_refused",
						reason: "budget",
						...over,
						next:
							own === undefined
								? budgetNext(over.spent, over.budget)
								: ownBudgetNext(over.spent, over.budget),
					} as AskAnswer,
				};
			}
			const tools = listed.map(
				(each): ListedTool =>
					form === "full"
						? mcpEntry(each)
						: { name: each.name, description: shortLine(each.description) },
			);
			const sent = yield* sentMessages(name, messagesOf(options));
			const request: ModelRequest = {
				...(options.instructions === undefined
					? {}
					: { instructions: options.instructions }),
				...(options.temperature === undefined
					? {}
					: { temperature: options.temperature }),
				...(options.maxOutputTokens === undefined
					? {}
					: { maxOutputTokens: options.maxOutputTokens }),
				...(shaped === undefined ? {} : { shape: shaped as ObjectJsonSchema }),
				messages: sent.messages,
				tools,
			};
			const erased = sent.erased.length === 0 ? {} : { erased: sent.erased };
			let links: ReadonlyArray<Link<ME, string | undefined>>;
			let reason: string;
			if (isRouted(model)) {
				const routing = model.choose({
					...request,
					ask: name,
					hint: options.hint ?? {},
				});
				const picked = model.models[routing.model];
				if (picked === undefined) {
					return yield* Effect.die(
						new Error(
							unknownChoice(`ask ${name}`, routing.model, model.models),
						),
					);
				}
				links = linksOf(routing.model, picked, model.models);
				reason = routing.reason;
			} else {
				links = [[model.id, model]];
				reason = ONE_MODEL;
			}
			const at = yield* calledAt;
			const rateOf = new Map<string, Rate>();
			if (pricing !== undefined) {
				for (const [each] of links) {
					if (each === undefined) {
						return yield* Effect.die(
							new Error(
								`ask ${name}: its model names no id, so it cannot be priced; next: give the model an id, or route it`,
							),
						);
					}
					const rate = pricing.rates[each];
					if (
						rate === undefined ||
						priceOf(NONE_USED, rate, at) === undefined
					) {
						return {
							result: {
								type: "ask_refused",
								reason: "unpriced",
								model: each,
								next: unpricedNext(each),
							} as AskAnswer,
						};
					}
					rateOf.set(each, rate);
				}
			}
			const { id: flow } = yield* FlowContext;
			const bill = yield* Bill;
			const costOf = (
				usage: Usage,
				chosen: string | undefined,
				failed: Pick<StepCost, "failed"> = {},
			): StepCost =>
				costedAt(usage, {
					model: chosen,
					reason,
					at,
					bound: links.find(([name]) => name === chosen)?.[1].bound,
					rate: chosen === undefined ? undefined : rateOf.get(chosen),
					...failed,
				});
			const billed = (type: Billed["type"], cost: StepCost) => {
				if (bill !== undefined) bill.open = [{ type, cost }];
			};
			let told = false;
			const answered = yield* inOrder(
				links,
				(link) => {
					const chosen = links.find(([, each]) => each === link)?.[0];
					const { stream } = link;
					let used: Usage = {
						model: chosen ?? "unknown",
						input: Number.NaN,
						output: Number.NaN,
					};
					const asked =
						sink !== undefined && stream !== undefined
							? stream(request, (text) => {
									if (!told) billed(LOST, costOf(used, chosen));
									told = true;
									return sink({ flow, step: name, text });
								})
							: link.call(request);
					return asked.pipe(
						Effect.provideService(UsageSoFar, (usage) => {
							used = usage;
							billed(LOST, costOf(used, chosen));
						}),
						Effect.tapError(() =>
							Effect.sync(() => {
								if (bill === undefined) return;
								bill.lost = [...bill.lost, ...bill.open];
								bill.open = [];
							}),
						),
					);
				},
				() => !told,
			);
			const reply: ModelAnswer = answered.answer;
			const before = answered.failed.flatMap(({ model: was, failure }) =>
				was === undefined ? [] : [{ model: was, failure }],
			);
			const failed = before.length === 0 ? {} : { failed: before };
			const cost = costOf(reply.usage, answered.model, failed);
			billed(LOST, cost);
			const { journal } = yield* FlowContext;
			const last = lastInstructions(journal.facts);
			const instructions =
				options.instructions === undefined
					? last === undefined
						? {}
						: { instructions: null }
					: options.instructions === last
						? {}
						: { instructions: options.instructions };
			if ("text" in reply) {
				const read =
					shape === undefined ? undefined : readAnswer(shape, reply.text);
				if (read !== undefined && "issues" in read) {
					billed("answer_misfit", cost);
					return yield* Effect.fail(
						new AnswerMisfit({ step: name, issues: read.issues, cost }),
					);
				}
				return {
					result: {
						type: "model_answered",
						text: reply.text,
						...(reply.provider === undefined
							? {}
							: { provider: reply.provider }),
					} as AskAnswer,
					cost,
					...instructions,
					...erased,
				};
			}
			const said = reply.said === undefined ? {} : { said: reply.said };
			if ("tools" in reply) {
				const calls: Array<ChosenCall> = [];
				for (const [k, call] of reply.tools.entries()) {
					const refused = yield* refusalOf(listed, call, options.refuse);
					const recorded = {
						name: call.name,
						input: call.input,
						id:
							call.id ??
							`${name}${RUN_SEPARATOR}${call.name}${POSITION_SEPARATOR}${k + 1}`,
						...(call.provider === undefined ? {} : { provider: call.provider }),
					};
					const approval = recordedApproval(listed, call.name);
					calls.push(
						refused === undefined
							? {
									...recorded,
									...(approval === undefined ? {} : { approval }),
								}
							: { ...recorded, refused: refused.reason, next: refused.next },
					);
				}
				return {
					result: { type: "tools_chosen", calls, ...said } as AskAnswer,
					cost,
					...instructions,
					...erased,
				};
			}
			const refused = yield* refusalOf(listed, reply.tool, options.refuse);
			if (refused !== undefined) {
				return {
					result: {
						type: "tool_refused",
						name: reply.tool.name,
						reason: refused.reason,
						next: refused.next,
						input: reply.tool.input,
						id: reply.tool.id ?? `${name}${RUN_SEPARATOR}${reply.tool.name}`,
						...(reply.tool.provider === undefined
							? {}
							: { provider: reply.tool.provider }),
						...said,
					} as AskAnswer,
					cost,
					...instructions,
					...erased,
				};
			}
			const approval = recordedApproval(listed, reply.tool.name);
			return {
				result: {
					type: "tool_chosen",
					name: reply.tool.name,
					input: reply.tool.input,
					id: reply.tool.id ?? `${name}${RUN_SEPARATOR}${reply.tool.name}`,
					...(reply.tool.provider === undefined
						? {}
						: { provider: reply.tool.provider }),
					...said,
					...(approval === undefined ? {} : { approval }),
				} as AskAnswer,
				cost,
				...instructions,
				...erased,
			};
		});
		const choice = yield* stepAs(name, saidWhose(calling), {
			timeout: options.timeout,
		}).pipe(askedOver(exhausted));
		if (shape !== undefined && choice.type === "model_answered") {
			const read = readAnswer(shape, choice.text);
			if ("issues" in read) {
				return yield* Effect.fail(
					new AnswerUnread({ step: name, issues: read.issues }),
				);
			}
			return { ...choice, value: read.value };
		}
		const request = options.request;
		if (choice.type === "tools_chosen") {
			return yield* runCalls<RunFailure<T>>(name, listed, choice, request);
		}
		if (choice.type !== "tool_chosen") return choice;
		const chosen = yield* toolOf(name, listed, choice, "");
		if (needsGrant(choice)) {
			return withChoice(
				yield* requestStep(
					name,
					chosen,
					choice,
					"",
					request,
					choice.said?.text,
				),
				choice,
			);
		}
		return withChoice(
			yield* runStep<RunFailure<T>>(name, choice.name, chosen, choice, ""),
			choice,
		);
	}).pipe(Effect.provideService(AskWhose, options.whose)) as Asked<
		Shaped<AskReturned, S>,
		ME,
		T,
		S
	>;

export type AskReturned = Exclude<AskAnswer, Chosen | SeveralChosen>;

export type Shaped<R, S> = [S] extends [never]
	? R
	:
			| Exclude<R, { readonly type: "model_answered" }>
			| (Extract<R, { readonly type: "model_answered" }> & {
					readonly value: S;
			  });

type Asked<A, ME, T extends AnyTool, S = never> = Effect.Effect<
	A,
	| ME
	| RunFailure<T>
	| ([S] extends [never] ? never : AnswerMisfit | AnswerUnread)
	| FileUnread
	| RepeatedStep
	| StepRefused
	| Spent
	| StaleWrite
	| StoreError,
	Engine
>;

type Chosen = Extract<AskAnswer, { readonly type: "tool_chosen" }>;

type SeveralChosen = Extract<AskAnswer, { readonly type: "tools_chosen" }>;

const refusalOf = (
	listed: ReadonlyArray<AnyTool>,
	call: ModelCall,
	refuse: ((tool: string) => Refusal | undefined) | undefined,
): Effect.Effect<
	{ readonly reason: string; readonly next: string } | undefined
> =>
	Effect.gen(function* () {
		const named = listed.find((each) => each.name === call.name);
		if (named === undefined) {
			return { reason: NOT_OFFERED, next: offeredNext(listed) };
		}
		const here =
			refuse === undefined || named.name === DESCRIBE
				? undefined
				: refuse(named.name);
		if (here !== undefined) {
			if (here.next.trim() === "") {
				return yield* Effect.die(
					new Error(
						`refuse: its refusal of ${named.name} has no next; next: say what the model should do instead`,
					),
				);
			}
			return { reason: here.reason, next: here.next };
		}
		const decoded = yield* Effect.result(
			Schema.decodeUnknownEffect(named.input)(call.input),
		);
		if (decoded._tag === "Failure") {
			return {
				reason: decoded.failure.message,
				next: listed.some((each) => each.name === DESCRIBE)
					? schemaNext(named.name)
					: listedSchemaNext(named.name),
			};
		}
		if (named.name === DESCRIBE) {
			const { name: described } = decoded.success as { name: string };
			if (!listed.some((each) => each.name === described)) {
				return {
					reason: `no tool named ${JSON.stringify(described)} is offered`,
					next: offeredNext(listed),
				};
			}
		}
		return undefined;
	});

const withChoice = (
	answer: AskAnswer,
	choice: {
		readonly input: unknown;
		readonly provider?: Opaque;
		readonly said?: Said;
	},
): AskAnswer => {
	const own = answer as CallAnswer;
	return {
		...own,
		...("input" in own ? {} : { input: choice.input }),
		...(choice.provider === undefined ? {} : { provider: choice.provider }),
		...(choice.said === undefined ? {} : { said: choice.said }),
	} as AskAnswer;
};

const runCalls = <E>(
	name: string,
	listed: ReadonlyArray<AnyTool>,
	choice: SeveralChosen,
	request: AskRequest | undefined,
): Effect.Effect<
	AskAnswer,
	E | RepeatedStep | StepRefused | StaleWrite | StoreError,
	Engine
> =>
	Effect.gen(function* () {
		const calls: Array<CallAnswer> = [];
		for (const [k, call] of choice.calls.entries()) {
			if (call.refused !== undefined) {
				calls.push({
					type: "tool_refused",
					name: call.name,
					reason: call.refused,
					next: call.next,
					input: call.input,
					id: call.id,
					...(call.provider === undefined ? {} : { provider: call.provider }),
				});
				continue;
			}
			const position = `${POSITION_SEPARATOR}${k + 1}`;
			const chosen = yield* toolOf(name, listed, call, position);
			if (needsGrant(call)) {
				const requested = yield* requestStep(
					name,
					chosen,
					call,
					position,
					request,
					choice.said?.text,
				);
				calls.push(withChoice(requested, call) as CallAnswer);
				continue;
			}
			const ran = yield* runStep<E>(name, call.name, chosen, call, position);
			calls.push(withChoice(ran, call) as CallAnswer);
		}
		return {
			type: "tools_called",
			calls,
			...(choice.said === undefined ? {} : { said: choice.said }),
		} as AskAnswer;
	});

const listing = (
	label: string,
	whom: string,
	held: ReadonlyArray<AnyTool>,
): Effect.Effect<
	{ readonly listed: ReadonlyArray<AnyTool>; readonly form: "names" | "full" },
	never,
	Engine
> =>
	Effect.gen(function* () {
		const offered = yield* OfferedTools;
		const own = offered ?? [];
		if (
			held.length !== own.length ||
			!held.every((each) => own.includes(each)) ||
			!own.every((each) => held.includes(each))
		) {
			return yield* Effect.die(
				new Error(
					`${label}: its tools (${namesOf(held)}) are not the flow's offered set (${namesOf(own)}); next: give ${whom} the tools given to offer`,
				),
			);
		}
		const context = yield* FlowContext;
		const form =
			find(context.journal.facts, "flow_started")?.payload.listing === "full"
				? "full"
				: "names";
		return {
			listed: cutTo(listedOf(offered, form), context.from, context.cut),
			form,
		};
	});

const chosenOf = (
	ask: string,
	listed: ReadonlyArray<AnyTool>,
	choice: { readonly name: string },
): Effect.Effect<AnyTool> => {
	const chosen = listed.find((each) => each.name === choice.name);
	return chosen === undefined
		? Effect.die(
				new DefinitionDiffers({
					step: ask,
					tool: choice.name,
					reason: "not offered",
				}),
			)
		: Effect.succeed(chosen);
};

const ranIn = (facts: ReadonlyArray<JournalFact>, step: string): boolean => {
	const result = find(facts, "step_completed", "step", step)?.payload.result;
	const type =
		typeof result === "object" && result !== null
			? (result as { readonly type?: unknown }).type
			: undefined;
	return (
		type === "tool_called" ||
		type === "tool_unavailable" ||
		type === "tool_refused" ||
		type === "tool_requested"
	);
};

const toolOf = (
	ask: string,
	listed: ReadonlyArray<AnyTool>,
	choice: { readonly name: string },
	position: string,
): Effect.Effect<AnyTool | undefined, never, Engine> =>
	Effect.gen(function* () {
		const { journal } = yield* FlowContext;
		if (
			ranIn(journal.facts, `${ask}${RUN_SEPARATOR}${choice.name}${position}`)
		) {
			return undefined;
		}
		return yield* chosenOf(ask, listed, choice);
	});

const runStep = <E>(
	name: string,
	tool: string,
	chosen: AnyTool | undefined,
	choice: {
		readonly input: unknown;
		readonly id: string;
		readonly approval?: boolean;
	},
	position: string,
): Effect.Effect<
	AskAnswer,
	E | RepeatedStep | StepRefused | StaleWrite | StoreError,
	Engine
> =>
	answeringStep(
		`${name}${RUN_SEPARATOR}${tool}${position}`,
		Effect.gen(function* () {
			if (chosen === undefined) {
				return yield* Effect.die(
					new DefinitionDiffers({ step: name, tool, reason: "not offered" }),
				);
			}
			return yield* ranTool<E>(name, tool, chosen, choice, undefined);
		}).pipe(saidWhose),
		refusedAs(tool, choice.id),
	);

const requestStep = (
	name: string,
	chosen: AnyTool | undefined,
	call: {
		readonly name: string;
		readonly input: unknown;
		readonly id: string;
	},
	position: string,
	request: AskRequest | undefined,
	said: string | undefined,
): Effect.Effect<
	AskAnswer,
	RepeatedStep | StepRefused | StaleWrite | StoreError,
	Engine
> => {
	const at = `${name}${RUN_SEPARATOR}${call.name}${position}`;
	return answeringStep(
		at,
		Effect.gen(function* () {
			if (chosen === undefined) {
				return yield* Effect.die(
					new DefinitionDiffers({
						step: name,
						tool: call.name,
						reason: "not offered",
					}),
				);
			}
			if (request === undefined) {
				return yield* Effect.die(
					new DefinitionDiffers({
						step: name,
						tool: call.name,
						reason: "no request",
					}),
				);
			}
			const opened = yield* Effect.result(
				Effect.flatMap(
					request({
						name: call.name,
						input: call.input,
						id: call.id,
						...(said === undefined ? {} : { said }),
					}),
					(asked) =>
						"request" in asked
							? notifyRequest(asked.request, asked.notify)
							: Effect.map(
									openRequest({
										call: asked.call ?? { name: call.name, input: call.input },
										for: asked.for,
										may: asked.may,
										why: asked.why,
										notify: asked.notify,
									}),
									({ result }) => ({
										result: {
											...result,
											...(asked.forMayAnswer === undefined
												? {}
												: { forMayAnswer: asked.forMayAnswer }),
											...(asked.forMayAnswer === true
												? { for: asked.for }
												: {}),
										},
									}),
								),
				),
			);
			if (opened._tag === "Failure") {
				return { result: refusedAs(call.name, call.id)(opened.failure) };
			}
			return {
				result: {
					type: "tool_requested",
					name: call.name,
					input: call.input,
					id: call.id,
					...opened.success.result,
				} as AskAnswer,
			};
		}).pipe(saidWhose),
		refusedAs(call.name, call.id),
	);
};

const AskWhose = Context.Reference<Whose | undefined>("@psytogen/flow/Whose", {
	defaultValue: () => undefined,
});

const REFUSED: ReadonlySet<AskAnswer["type"]> = new Set([
	"ask_refused",
	"tool_unavailable",
]);

const saidWhose = <B extends StepAnswer<AskAnswer>, E, R>(
	run: Effect.Effect<B, E, R>,
): Effect.Effect<StepAnswer<AskAnswer>, E, R> =>
	Effect.flatMap(AskWhose, (whose) =>
		Effect.map(run, (answer) =>
			whose === undefined || REFUSED.has(answer.result.type)
				? answer
				: { ...answer, whose },
		),
	);

const refusedAs =
	(tool: string, id: string) =>
	({ reason, next }: Refusal): AskAnswer =>
		({
			type: "tool_unavailable",
			name: tool,
			reason,
			next,
			id,
		}) as AskAnswer;

interface Grant {
	readonly by: string;
	readonly request: string;
	readonly head: number;
	readonly given: string | null | undefined;
}

const ranTool = <E>(
	name: string,
	tool: string,
	chosen: AnyTool,
	choice: {
		readonly input: unknown;
		readonly id: string;
		readonly approval?: boolean;
	},
	granted: Grant | undefined,
) =>
	Effect.gen(function* () {
		const refused = refusedAs(tool, choice.id);
		const input = yield* Effect.orDie(
			Effect.mapError(
				Schema.decodeUnknownEffect(chosen.input)(choice.input),
				() =>
					new DefinitionDiffers({ step: name, tool, reason: "input refused" }),
			),
		);
		const marked = choice.approval === false || granted !== undefined;
		const read: { role?: string | null } = {};
		const staged: Array<Recorded | Staged> = [];
		const unit = unitOfWork(`the run of ${tool}`, staged);
		const ran = yield* (chosen as Tool<unknown, unknown, E, Writes>)
			.run(input)
			.pipe(
				Effect.provideService(ChoiceMarked, marked),
				Effect.provideService(
					Granted,
					granted === undefined
						? undefined
						: { by: granted.by, given: granted.given, read },
				),
				Effect.provideService(Writes, unit.writes),
				Effect.ensuring(unit.close),
			);
		const output = ran instanceof Answered ? ran.output : ran;
		const unapproved = !marked && staged.length > 0;
		const step = yield* Writes;
		if (granted !== undefined) {
			step.stage({
				entityId: granted.request,
				facts: [
					requestFact(granted.request, {
						type: "request_ran",
						...(Object.hasOwn(read, "role") ? { role: read.role ?? null } : {}),
					}),
				],
				after: granted.head,
			});
		}
		if (!unapproved) {
			for (const write of staged) step.stage(write);
		}
		const beside =
			ran instanceof Answered ? { reads: ran.reads, cost: ran.cost } : {};
		if (unapproved) {
			return {
				result: refused(unapprovedRefusal(tool, "writes")),
				...beside,
			};
		}
		if (output instanceof Unavailable) {
			return { result: refused(output), ...beside };
		}
		return {
			result: {
				type: "tool_called",
				name: tool,
				input: choice.input,
				output,
				id: choice.id,
			} as AskAnswer,
			...beside,
		};
	});

export const Granted = Context.Reference<
	| {
			readonly by: string;
			readonly given: string | null | undefined;
			readonly read: { role?: string | null };
	  }
	| undefined
>("@psytogen/flow/Granted", { defaultValue: () => undefined });

export const listedTools = <T extends AnyTool>(
	tools: ReadonlyArray<T>,
): Effect.Effect<ReadonlyArray<AnyTool>, never, Engine> =>
	Effect.map(
		listing("listedTools", "listedTools", tools),
		({ listed }) => listed,
	);

export const runGranted = <T extends AnyTool, const N>(
	written: Fixed<N>,
	request: string,
	options: Keyed & { readonly tools: ReadonlyArray<T> },
): Effect.Effect<
	AskAnswer,
	RunFailure<T> | RepeatedStep | StepRefused | StaleWrite | StoreError,
	Engine
> =>
	Effect.gen(function* () {
		const name = `${yield* nameFor("granted run", written, options)}${RUN_SEPARATOR}run`;
		const { listed } = yield* listing(
			`runGranted ${name}`,
			"runGranted",
			options.tools,
		);
		const seen = { tool: "" };
		return yield* answeringStep(
			name,
			Effect.gen(function* () {
				const { store, journal } = yield* FlowContext;
				const die = (problem: string) =>
					Effect.die(
						new Error(
							`runGranted ${name}: ${request} ${problem}; next: run a request this flow opened once its answer grants it`,
						),
					);
				if (!requestIdsOf(journal.facts).includes(request)) {
					return yield* die("is no request of this flow");
				}
				const read = requestOf(yield* Effect.orDie(store.load(request)));
				if (read === undefined) return yield* die("holds no facts");
				if (
					!REQUEST_MOVES.request_ran.from.includes(read.state) ||
					read.by === undefined
				) {
					return yield* die(REQUEST_SAID[read.state]);
				}
				const granter = userOf(read.by);
				if (granter === undefined) {
					return yield* die(`is granted by ${read.by}, no person`);
				}
				const { call } = read.opened;
				const given = (yield* GivenGrants)?.(request);
				const chosen = listed.find((each) => each.name === call.name);
				seen.tool = call.name;
				if (chosen === undefined) {
					return yield* Effect.die(
						new DefinitionDiffers({
							step: name,
							tool: call.name,
							reason: "not offered",
						}),
					);
				}
				return yield* ranTool<RunFailure<T>>(
					name,
					call.name,
					chosen,
					{ input: call.input, id: request, approval: true },
					{ by: granter, request, head: read.head, given },
				).pipe(
					saidWhose,
					Effect.provideService(AskWhose, personIn(read.opened.for)),
				);
			}),
			(refusal) => refusedAs(seen.tool, request)(refusal),
		);
	});

export type AskUntilOptions<T extends AnyTool, S = never> = AskOptions<T, S> &
	AskUntilOwn<T>;

interface AskUntilOwn<T extends AnyTool> {
	readonly tools: ReadonlyArray<T>;
	readonly budget?: undefined;
	readonly turns: number;
	readonly until?: ((answer: AskAnswer) => boolean) | undefined;
}

export interface Turns<S = never> {
	readonly answers: ReadonlyArray<Shaped<AskReturned, S>>;
	readonly ended: "until" | "refused" | "turns";
}

type Continued = Exclude<AskReturned, { readonly type: "ask_refused" }>;

const resultOf = (answer: CallAnswer): unknown =>
	answer.type === "tool_called"
		? answer.output
		: answer.type === "tool_requested"
			? requestedOf(answer)
			: answer.type === "tool_unavailable"
				? { unavailable: answer.reason, next: answer.next }
				: { refused: answer.reason, next: answer.next };

const ASKED_NEXT =
	"tell the person it is asked for; the answer comes in a later message, and the call runs only once granted";

const requestedOf = ({
	notified = [],
	forMayAnswer,
	for: asker,
}: {
	readonly notified?: ReadonlyArray<string> | undefined;
	readonly forMayAnswer?: boolean | undefined;
	readonly for?: string | undefined;
}) =>
	notified.length > 0
		? {
				requested: `${notified.length} ${notified.length === 1 ? "person was" : "people were"} notified, leaving out anyone notified of it before, and everyone who may make this call sees it in their list; it has not run`,
				next: ASKED_NEXT,
			}
		: forMayAnswer === true && asker !== undefined
			? {
					requested: `nobody was notified: it waits in the list of everyone who may make this call, the person you act for, ${asker}, among them; it has not run`,
					next: `tell the person they may grant it themselves; to notify them, call access for the same call again with notify ${JSON.stringify([asker])}`,
				}
			: {
					requested: `nobody was notified: it waits in the list of everyone who may make this call${forMayAnswer === false ? ", the person you act for not among them" : ""}; it has not run`,
					next: "tell the person it is asked for; to notify someone who may make it, call access for the same call again naming them in notify",
				};

const addTurn = (messages: Array<ModelMessage>, answer: Continued): void => {
	if (answer.type === "model_answered") {
		messages.push({
			role: "model",
			parts: [
				{
					type: "text",
					text: answer.text,
					...(answer.provider === undefined
						? {}
						: { provider: answer.provider }),
				},
			],
		});
		return;
	}
	const calls = answer.type === "tools_called" ? answer.calls : [answer];
	if (calls.length === 0) return;
	const { said } = answer;
	const opened: ReadonlyArray<ModelPart> =
		said === undefined
			? []
			: [
					{
						type: "text",
						text: said.text,
						...(said.provider === undefined ? {} : { provider: said.provider }),
					},
				];
	messages.push({
		role: "model",
		parts: [
			...opened,
			...calls.map(
				(each): ModelPart => ({
					type: "call",
					id: each.id,
					name: each.name,
					input: each.input,
					...(each.provider === undefined ? {} : { provider: each.provider }),
				}),
			),
		],
	});
	messages.push({
		role: "tool",
		results: calls.map((each) => ({
			id: each.id,
			name: each.name,
			output: resultOf(each),
		})),
	});
};

const isText = (answer: AskAnswer): boolean => answer.type === "model_answered";

export const askUntil = <ME, const N, T extends AnyTool = never, S = never>(
	written: Fixed<N>,
	model: Model<ME>,
	options: AskUntilOptions<T, S>,
): Asked<Turns<S>, ME, T, S> =>
	Effect.gen(function* () {
		const { turns } = options;
		const name = yield* nameFor("ask", written, options);
		const problem = askProblem(`askUntil ${name}`, { ...options, turns });
		if (problem !== undefined) return yield* Effect.die(new Error(problem));
		const until = options.until ?? isText;
		const answers: Array<Shaped<AskReturned, S>> = [];
		const messages: Array<ModelMessage> = [...messagesOf(options)];
		for (let turn = 1; ; turn += 1) {
			const answer = yield* askAs(`${name}${KEY_SEPARATOR}${turn}`, model, {
				...(options.instructions === undefined
					? {}
					: { instructions: options.instructions }),
				...(options.temperature === undefined
					? {}
					: { temperature: options.temperature }),
				...(options.maxOutputTokens === undefined
					? {}
					: { maxOutputTokens: options.maxOutputTokens }),
				messages: [...messages],
				tools: options.tools,
				...(options.hint === undefined ? {} : { hint: options.hint }),
				...(options.timeout === undefined ? {} : { timeout: options.timeout }),
				...(options.refuse === undefined ? {} : { refuse: options.refuse }),
				...(options.request === undefined ? {} : { request: options.request }),
				...(options.shape === undefined ? {} : { shape: options.shape }),
				...(options.whose === undefined ? {} : { whose: options.whose }),
			});
			answers.push(answer);
			if (answer.type === "ask_refused") return { answers, ended: "refused" };
			if (until(answer)) return { answers, ended: "until" };
			if (turn === turns) return { answers, ended: "turns" };
			addTurn(messages, answer);
		}
	}) as Asked<Turns<S>, ME, T, S>;
