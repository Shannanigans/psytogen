export const KEY_SEPARATOR = "-";

export const RUN_SEPARATOR = "/";

export const POSITION_SEPARATOR = "#";

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

type Characters<S, Read = never> = S extends `${infer C}${infer Rest}`
	? Characters<Rest, Read | C>
	: Read;

type Letter = Characters<typeof LETTERS>;

type IsName<S> = S extends `${infer C}${infer Rest}`
	? C extends Letter
		? Rest extends ""
			? true
			: IsName<Rest>
		: false
	: false;

type Unfixed = string & {
	readonly unfixed: "a name is letters alone, written out in the code; next: give what varies as { key }";
};

export type Fixed<N> = 0 extends 1 & N
	? never
	: N extends string
		? IsName<N> extends true
			? N
			: Unfixed
		: never;

export const isName = (said: unknown): said is string =>
	typeof said === "string" &&
	said !== "" &&
	[...said].every((each) => LETTERS.includes(each));

export type Key = string | number;

export interface Keyed {
	readonly key?: Key | undefined;
}

const escaped = (each: string): string =>
	"%/#\0".includes(each) || /\p{Surrogate}/u.test(each)
		? `%${each.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`
		: each;

export const keyed = (name: string, key: Key | undefined): string =>
	key === undefined
		? name
		: `${name}${KEY_SEPARATOR}${Array.from(String(key), escaped).join("")}`;

export const nameIn = (step: string): string => step.replace(/[-/#].*$/s, "");
