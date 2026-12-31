import { Effect } from "effect";
import type { EmbeddingAnswer, EmbeddingModel } from "./model.js";

const TEXTS: ReadonlyArray<string> = [
	"A refund is issued within fourteen days of a return.",
	"The courier scans every parcel at the depot.",
];

const SAME = 0.999;

const isCount = (value: unknown): boolean =>
	typeof value === "number" && Number.isInteger(value) && value >= 0;

const cosine = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => {
	let dot = 0;
	let left = 0;
	let right = 0;
	for (let at = 0; at < a.length; at += 1) {
		const x = a[at] as number;
		const y = b[at] as number;
		dot += x * y;
		left += x * x;
		right += y * y;
	}
	return dot / Math.sqrt(left * right);
};

const vectorFailures = (
	label: string,
	dimensions: number,
	values: number,
	answer: EmbeddingAnswer,
): Array<string> => {
	const vectors = (answer.vectors ?? []) as ReadonlyArray<
		ReadonlyArray<unknown>
	>;
	if (vectors.length !== values) {
		return [
			`${label}: answered ${vectors.length} vectors for ${values} values`,
		];
	}
	const failures: Array<string> = [];
	vectors.forEach((vector, index) => {
		if (vector.length !== dimensions) {
			failures.push(
				`${label}: vector ${index} has ${vector.length} values, not ${dimensions}`,
			);
			return;
		}
		const at = vector.findIndex(
			(x) => typeof x !== "number" || !Number.isFinite(x),
		);
		if (at !== -1) {
			failures.push(
				`${label}: vector ${index} holds ${String(vector[at])} at ${at}, not a finite number`,
			);
		}
	});
	return failures;
};

const usageFailures = (
	label: string,
	id: string,
	answer: EmbeddingAnswer,
): Array<string> => {
	const failures: Array<string> = [];
	const usage = answer.usage as
		| Partial<Record<keyof EmbeddingAnswer["usage"], unknown>>
		| undefined;
	if (usage?.model !== id) {
		failures.push(
			`${label}: usage.model ${String(usage?.model)} is not the embedder's id ${id}`,
		);
	}
	if (!isCount(usage?.input)) {
		failures.push(
			`${label}: usage.input ${String(usage?.input)} is not an integer >= 0`,
		);
	}
	if (usage?.output !== 0) {
		failures.push(`${label}: usage.output ${String(usage?.output)} is not 0`);
	}
	if (usage?.cached !== undefined) {
		failures.push(
			`${label}: usage.cached ${String(usage.cached)} is given; an embedding reads nothing from a cache`,
		);
	}
	return failures;
};

export const embeddingContract = <E>(
	embedder: EmbeddingModel<E>,
): Effect.Effect<ReadonlyArray<string>, E> =>
	Effect.gen(function* () {
		const { id, dimensions } = embedder;
		if (!Number.isInteger(dimensions) || dimensions < 1) {
			return [
				`dimensions: ${String(dimensions)} is not a whole number of at least 1`,
			];
		}
		const failures: Array<string> = [];

		const first = yield* embedder.embed({ values: TEXTS });
		const firstFailures = vectorFailures(
			"vectors",
			dimensions,
			TEXTS.length,
			first,
		);
		failures.push(...firstFailures);
		failures.push(...usageFailures("usage", id, first));

		const back = [...TEXTS].reverse();
		const again = yield* embedder.embed({ values: back });
		const againFailures = vectorFailures(
			"order",
			dimensions,
			back.length,
			again,
		);
		failures.push(...againFailures);
		failures.push(...usageFailures("order", id, again));
		if (firstFailures.length === 0 && againFailures.length === 0) {
			TEXTS.forEach((text, at) => {
				const asked = back.indexOf(text);
				const c = cosine(
					first.vectors[at] as ReadonlyArray<number>,
					again.vectors[asked] as ReadonlyArray<number>,
				);
				if (!(c >= SAME)) {
					failures.push(
						`order: text ${at}'s vector, asked again at ${asked}, has a cosine of ${String(c)} to its first, not at least ${SAME}`,
					);
				}
			});
		}

		if (firstFailures.length === 0) {
			const c = cosine(
				first.vectors[0] as ReadonlyArray<number>,
				first.vectors[1] as ReadonlyArray<number>,
			);
			if (!(c < SAME)) {
				failures.push(
					`distinct: the two texts' vectors have a cosine of ${String(c)}, not below ${SAME}`,
				);
			}
		}

		const empty = yield* embedder.embed({ values: [] });
		failures.push(...vectorFailures("empty", dimensions, 0, empty));
		failures.push(...usageFailures("empty", id, empty));
		const input = empty.usage?.input;
		if (isCount(input) && input !== 0) {
			failures.push(`empty: usage.input ${input} for no values, not 0`);
		}
		return failures;
	});
