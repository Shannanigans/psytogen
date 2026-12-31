import { Effect } from "effect";
import type { Model, ModelAnswer, ModelCall, ModelRequest } from "./model.js";
import type { ListedTool, ObjectJsonSchema } from "./tool.js";

const LOOKUP: ListedTool = {
	name: "lookup",
	description: "Looks up an order by its id.",
};

const DESCRIBE: ListedTool = {
	name: "describe",
	description:
		"Gives one offered tool's full description and input schema, by its name.",
};

const TOOLS: ReadonlyArray<ListedTool> = [LOOKUP, DESCRIBE];

const PLAIN = "Reply with one word: the capital of France.";

const CHOOSE = 'Call the tool lookup with the input {"orderId": "o-1"}.';

const ORDER_ID = "o-1";

const REFUSE =
	"Reply with one word: the colour of a clear daytime sky. Use no tool.";

const SEVERAL =
	'Call the tool lookup twice in one reply: once with the input {"orderId": "o-1"} and once with {"orderId": "o-2"}.';

const ORDER_IDS = ["o-1", "o-2"];

const PAIRED = "Reply with one word: the status the tool answered.";

const STATUS = "shipped";

const FALLBACK_ID = "contract/lookup";

const SHAPED = "Name the city where the Eiffel Tower stands, and its country.";

const IMAGE = "Reply with one word: the colour that fills this image.";

const COLOUR = "red";

const RED_PNG = Uint8Array.from(
	Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mO4w8BAEmIY1TCqYfhqAADSz9wBDE0DgAAAAABJRU5ErkJggg==",
		"base64",
	),
);

const SHAPE_KEYS = ["city", "country"];

const SHAPE: ObjectJsonSchema = {
	type: "object",
	properties: Object.fromEntries(
		SHAPE_KEYS.map((key) => [key, { type: "string" }]),
	),
	required: SHAPE_KEYS,
	additionalProperties: false,
};

const callsOf = (answer: ModelAnswer): ReadonlyArray<ModelCall> =>
	"tools" in answer ? answer.tools : "tool" in answer ? [answer.tool] : [];

const namesOf = (answer: ModelAnswer): string =>
	callsOf(answer)
		.map((call) => call.name)
		.join(", ");

const isPlain = (value: unknown): boolean =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const shapeFailure = (text: string): string | undefined => {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return `the text ${JSON.stringify(text)} is not JSON`;
	}
	const held =
		isPlain(value) &&
		Object.keys(value as object)
			.sort()
			.join(",") === SHAPE_KEYS.join(",") &&
		SHAPE_KEYS.every(
			(key) => typeof (value as Record<string, unknown>)[key] === "string",
		);
	return held
		? undefined
		: `the value ${text} is not an object of ${SHAPE_KEYS.join(" and ")}, each a string, and no other key`;
};

const isCount = (value: unknown): boolean =>
	typeof value === "number" && Number.isInteger(value) && value >= 0;

const usageFailures = (label: string, answer: ModelAnswer): Array<string> => {
	const failures: Array<string> = [];
	const usage = answer.usage as
		| Partial<Record<keyof ModelAnswer["usage"], unknown>>
		| undefined;
	if (typeof usage?.model !== "string" || usage.model === "") {
		failures.push(`${label}: usage.model is not a non-empty string`);
	}
	if (!isCount(usage?.input)) {
		failures.push(
			`${label}: usage.input ${String(usage?.input)} is not an integer >= 0`,
		);
	}
	if (!isCount(usage?.output)) {
		failures.push(
			`${label}: usage.output ${String(usage?.output)} is not an integer >= 0`,
		);
	}
	return failures;
};

const cachedFailures = (
	label: string,
	name: string,
	answer: ModelAnswer,
): Array<string> => {
	const usage = answer.usage as
		| Partial<Record<keyof ModelAnswer["usage"], unknown>>
		| undefined;
	const cached = usage?.cached;
	const input = usage?.input;
	if (cached === undefined) return [];
	const within =
		typeof cached === "number" &&
		typeof input === "number" &&
		Number.isInteger(cached) &&
		cached >= 1 &&
		cached <= input;
	return within
		? []
		: [
				`${label}: the ${name} answer's usage.cached ${String(cached)} is not an integer from 1 to its usage.input ${String(input)}`,
			];
};

const outsideFailures = (
	label: string,
	answer: ModelAnswer,
	tools: ReadonlyArray<ListedTool>,
): Array<string> =>
	callsOf(answer)
		.filter((call) => !tools.some((each) => each.name === call.name))
		.map((call) => `${label}: ${call.name} is not in the offered set`);

interface Asked {
	readonly answer: ModelAnswer;
	readonly joined?: string;
}

const joinFailures = (label: string, asked: Asked): Array<string> =>
	asked.joined !== undefined &&
	"text" in asked.answer &&
	asked.joined !== asked.answer.text
		? [
				`${label}: the deltas joined ${JSON.stringify(asked.joined)} are not the text ${JSON.stringify(asked.answer.text)}`,
			]
		: [];

const cases = <E>(
	prefix: string,
	asking: (request: ModelRequest) => Effect.Effect<Asked, E>,
): Effect.Effect<Array<string>, E> =>
	Effect.gen(function* () {
		const failures: Array<string> = [];
		const label = (name: string) => `${prefix}${name}`;

		const plainAsked = yield* asking({
			messages: [{ role: "user", text: PLAIN }],
			tools: [],
		});
		const plain = plainAsked.answer;
		failures.push(...outsideFailures(label("plain"), plain, []));
		if (!("text" in plain)) {
			failures.push(
				`${label("plain")}: chose ${namesOf(plain)} when no tool was offered`,
			);
		} else if (plain.text.trim() === "") {
			failures.push(`${label("plain")}: the text is empty`);
		}
		failures.push(...joinFailures(label("plain"), plainAsked));
		failures.push(...usageFailures(label("plain"), plain));

		const chosenAsked = yield* asking({
			messages: [{ role: "user", text: CHOOSE }],
			tools: TOOLS,
		});
		const chosen = chosenAsked.answer;
		failures.push(...outsideFailures(label("tool"), chosen, TOOLS));
		if ("tools" in chosen) {
			failures.push(
				`${label("tool")}: answered ${chosen.tools.length} calls, not one choice of ${LOOKUP.name}`,
			);
		} else if (!("tool" in chosen)) {
			failures.push(
				`${label("tool")}: answered a text, not a choice of ${LOOKUP.name}`,
			);
		} else if (chosen.tool.name !== LOOKUP.name) {
			failures.push(
				`${label("tool")}: chose ${chosen.tool.name}, not ${LOOKUP.name}`,
			);
		} else {
			const input = chosen.tool.input;
			if (
				typeof input !== "object" ||
				input === null ||
				(input as { readonly orderId?: unknown }).orderId !== ORDER_ID
			) {
				failures.push(
					`${label("tool")}: chose ${LOOKUP.name} with the input ${JSON.stringify(input)}, not one whose orderId is ${JSON.stringify(ORDER_ID)}`,
				);
			}
		}
		failures.push(...joinFailures(label("tool"), chosenAsked));
		failures.push(...usageFailures(label("tool"), chosen));

		const refusedAsked = yield* asking({
			messages: [{ role: "user", text: REFUSE }],
			tools: TOOLS,
		});
		const refused = refusedAsked.answer;
		failures.push(...outsideFailures(label("refusal"), refused, TOOLS));
		if (!("text" in refused)) {
			failures.push(
				`${label("refusal")}: chose ${namesOf(refused)} when no tool fits`,
			);
		}
		failures.push(...joinFailures(label("refusal"), refusedAsked));
		failures.push(...usageFailures(label("refusal"), refused));

		const severalAsked = yield* asking({
			messages: [{ role: "user", text: SEVERAL }],
			tools: TOOLS,
		});
		const several = severalAsked.answer;
		failures.push(...outsideFailures(label("several"), several, TOOLS));
		if (!("tools" in several)) {
			failures.push(
				`${label("several")}: answered ${"tool" in several ? "one call" : "a text"}, not two calls of ${LOOKUP.name}`,
			);
		} else {
			const orders = several.tools
				.map((call) =>
					String(
						(call.input as { readonly orderId?: unknown } | null)?.orderId,
					),
				)
				.sort();
			if (orders.join(",") !== ORDER_IDS.join(",")) {
				failures.push(
					`${label("several")}: the calls' orderIds are ${JSON.stringify(orders)}, not ${JSON.stringify(ORDER_IDS)}`,
				);
			}
			const ids = several.tools.map((call) => call.id);
			if (ids.some((id) => typeof id !== "string" || id === "")) {
				failures.push(`${label("several")}: a call has no id`);
			} else if (new Set(ids).size !== ids.length) {
				failures.push(`${label("several")}: two calls share an id`);
			}
		}
		failures.push(...joinFailures(label("several"), severalAsked));
		failures.push(...usageFailures(label("several"), several));

		for (const call of [...callsOf(chosen), ...callsOf(several)]) {
			if (call.provider !== undefined && !isPlain(call.provider)) {
				failures.push(
					`${label("provider")}: the call of ${call.name} carries a provider that is not an object`,
				);
			}
		}

		const [sent] = callsOf(chosen);
		const id = sent?.id ?? FALLBACK_ID;
		const pairedAsked = yield* asking({
			messages: [
				{ role: "user", text: CHOOSE },
				{
					role: "model",
					parts: [
						{
							type: "call",
							id,
							name: LOOKUP.name,
							input: sent?.input ?? { orderId: ORDER_ID },
							...(sent?.provider === undefined
								? {}
								: { provider: sent.provider }),
						},
					],
				},
				{
					role: "tool",
					results: [
						{
							id,
							name: LOOKUP.name,
							output: { orderId: ORDER_ID, status: STATUS },
						},
					],
				},
				{ role: "user", text: PAIRED },
			],
			tools: TOOLS,
		});
		const paired = pairedAsked.answer;
		if (!("text" in paired)) {
			failures.push(
				`${label("paired")}: chose ${namesOf(paired)}, not a text naming ${STATUS}`,
			);
		} else if (!paired.text.toLowerCase().includes(STATUS)) {
			failures.push(
				`${label("paired")}: the text ${JSON.stringify(paired.text)} does not name ${STATUS}`,
			);
		}
		failures.push(...joinFailures(label("paired"), pairedAsked));
		failures.push(...usageFailures(label("paired"), paired));

		const shapedAsked = yield* asking({
			messages: [{ role: "user", text: SHAPED }],
			tools: TOOLS,
			shape: SHAPE,
		});
		const shaped = shapedAsked.answer;
		failures.push(...outsideFailures(label("shaped"), shaped, TOOLS));
		if (!("text" in shaped)) {
			failures.push(
				`${label("shaped")}: chose ${namesOf(shaped)} where a text of the shape was asked`,
			);
		} else {
			const failure = shapeFailure(shaped.text);
			if (failure !== undefined)
				failures.push(`${label("shaped")}: ${failure}`);
		}
		failures.push(...joinFailures(label("shaped"), shapedAsked));
		failures.push(...usageFailures(label("shaped"), shaped));

		const imageAsked = yield* asking({
			messages: [
				{
					role: "user",
					text: IMAGE,
					files: [{ type: "file", mediaType: "image/png", bytes: RED_PNG }],
				},
			],
			tools: [],
		});
		const image = imageAsked.answer;
		failures.push(...outsideFailures(label("image"), image, []));
		if (!("text" in image)) {
			failures.push(
				`${label("image")}: chose ${namesOf(image)} when no tool was offered`,
			);
		} else if (!image.text.toLowerCase().includes(COLOUR)) {
			failures.push(
				`${label("image")}: the text ${JSON.stringify(image.text)} does not name ${COLOUR}`,
			);
		}
		failures.push(...joinFailures(label("image"), imageAsked));
		failures.push(...usageFailures(label("image"), image));

		for (const [name, answer] of [
			["plain", plain],
			["tool", chosen],
			["refusal", refused],
			["several", several],
			["paired", paired],
			["shaped", shaped],
			["image", image],
		] as const) {
			failures.push(...cachedFailures(label("cached"), name, answer));
		}

		return failures;
	});

export const modelContract = <E>(
	model: Model<E>,
): Effect.Effect<ReadonlyArray<string>, E> =>
	Effect.gen(function* () {
		const failures = yield* cases("", (request) =>
			model.call(request).pipe(Effect.map((answer): Asked => ({ answer }))),
		);
		const { stream } = model;
		if (stream !== undefined) {
			failures.push(
				...(yield* cases("stream ", (request) => {
					const deltas: Array<string> = [];
					return stream(request, (text) =>
						Effect.sync(() => {
							deltas.push(text);
						}),
					).pipe(
						Effect.map(
							(answer): Asked => ({ answer, joined: deltas.join("") }),
						),
					);
				})),
			);
		}
		return failures;
	});
