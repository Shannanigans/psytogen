import { describeTagged, tagOf } from "./describe.js";
import { storable } from "./store.js";

const isErrorLike = (
	value: unknown,
): value is { readonly name: string; readonly message: string } =>
	typeof value === "object" &&
	value !== null &&
	"name" in value &&
	"message" in value &&
	typeof value.name === "string" &&
	typeof value.message === "string";

const plain = (error: Error): object => ({
	name: error.name,
	message: error.message,
	...(error.cause === undefined ? {} : { cause: error.cause }),
	...(error as object),
});

export const failureKept = (error: unknown): unknown => {
	try {
		const text = JSON.stringify(error, function (this: unknown, key, value) {
			const raw = (this as Record<string, unknown>)[key];
			return raw instanceof Error ? plain(raw) : value;
		});
		return text === undefined ? undefined : storable(JSON.parse(text));
	} catch {
		const tag = tagOf(error);
		return storable({
			...(tag === undefined ? {} : { _tag: tag }),
			name: tag ?? "Error",
			message: describeTagged(error),
		});
	}
};

const ordered = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(ordered);
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(
		Object.entries(value)
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([key, each]) => [key, ordered(each)]),
	);
};

export const failureHanded = (kept: unknown): unknown => {
	const value = ordered(kept);
	if (!isErrorLike(value)) return value;
	const { name, message, ...fields } = value;
	const error = new Error(message);
	Object.defineProperty(error, "name", { value: name, configurable: true });
	return Object.defineProperties(
		error,
		Object.getOwnPropertyDescriptors(fields),
	);
};
