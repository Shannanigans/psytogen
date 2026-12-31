import type { Model, ModelRequest, RequestMessage } from "@psytogen/flow";
import { Effect } from "effect";

export const DEVELOPMENT_MODEL = "development";

export const NOT_A_REAL_MODEL =
	"[development model: not a real model, it calls no tool and costs nothing]";

const saidOf = (request: ModelRequest): string => {
	const last = request.messages.findLast(
		(message): message is Extract<RequestMessage, { role: "user" }> =>
			message.role === "user",
	);
	const said = `${NOT_A_REAL_MODEL} You said: ${JSON.stringify(last?.text ?? "")}`;
	const files = last?.files ?? [];
	return files.length === 0
		? said
		: `${said} and sent ${files.map((part) => (part.type === "file" ? `${part.mediaType} of ${part.bytes.length} bytes` : part.text)).join(", ")}`;
};

type Keywords = { readonly [keyword: string]: unknown };

const refOf = (schema: unknown): string | undefined => {
	const ref = (schema as Keywords | null)?.$ref;
	return typeof ref === "string" ? ref : undefined;
};

const plainest = (
	schema: unknown,
	root: Keywords,
	said: string,
	within: ReadonlySet<string> = new Set(),
): unknown => {
	if (typeof schema !== "object" || schema === null) return null;
	const s = schema as Keywords;
	const ref = refOf(s);
	if (ref !== undefined) {
		if (within.has(ref)) return null;
		const defs = root.$defs as Keywords | undefined;
		return plainest(
			defs?.[ref.replace(/^#\/\$defs\//, "")],
			root,
			said,
			new Set([...within, ref]),
		);
	}
	const next = (each: unknown) => plainest(each, root, said, within);
	if ("const" in s) return s.const;
	if (Array.isArray(s.enum)) return s.enum[0];
	const one = [s.anyOf, s.oneOf].find(Array.isArray);
	if (one !== undefined) {
		const ends = one.find((each) => {
			const at = refOf(each);
			return at === undefined || !within.has(at);
		});
		return next(ends ?? one[0]);
	}
	switch (Array.isArray(s.type) ? s.type[0] : s.type) {
		case "object": {
			const properties = (s.properties ?? {}) as Keywords;
			const required: ReadonlyArray<string> = Array.isArray(s.required)
				? s.required
				: [];
			return Object.fromEntries(
				required.map((key) => [key, next(properties[key])]),
			);
		}
		case "array":
			return Array.from(
				{ length: typeof s.minItems === "number" ? s.minItems : 0 },
				() => next(s.items),
			);
		case "string":
			return said;
		case "number":
		case "integer":
			return typeof s.minimum === "number" && s.minimum > 0
				? s.minimum
				: typeof s.maximum === "number" && s.maximum < 0
					? s.maximum
					: 0;
		case "boolean":
			return false;
		default:
			return null;
	}
};

const textOf = (request: ModelRequest): string => {
	const said = saidOf(request);
	return request.shape === undefined
		? said
		: JSON.stringify(plainest(request.shape, request.shape, said));
};

const USAGE = { model: DEVELOPMENT_MODEL, input: 0, output: 0 } as const;

export const developmentModel = (): Model & {
	readonly id: string;
	readonly stream: NonNullable<Model["stream"]>;
} => ({
	id: DEVELOPMENT_MODEL,
	call: (request) =>
		Effect.sync(() => ({ text: textOf(request), usage: USAGE })),
	stream: (request, emit) =>
		Effect.gen(function* () {
			const text = textOf(request);
			yield* emit(text);
			return { text, usage: USAGE };
		}),
});
