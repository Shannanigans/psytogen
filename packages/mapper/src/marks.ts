export type Whose =
	| { named: string }
	| { of: "starter" | "sender" | "first-named" };

export type FieldMark = { mark: "person" } | { mark: "personal"; whose: Whose };

export type FieldMarks = Record<string, FieldMark>;

export const WHOLE = "*";

export const peopleOf = (marks: FieldMarks | undefined): string[] =>
	Object.entries(marks ?? {}).flatMap(([at, { mark }]) =>
		mark === "person" ? [at] : [],
	);

export const areColumns = (people: readonly string[]): boolean =>
	people.every((at) => !/[.[]/.test(at));

const OF_WORDS = {
	starter: "the starter",
	sender: "the sender",
	"first-named": "the first person its facts name",
} as const;

export const whoseWords = (whose: Whose): string =>
	`personal, of ${"named" in whose ? `the person in ${whose.named}` : OF_WORDS[whose.of]}`;

export const markWords = (mark: FieldMark): string =>
	mark.mark === "person" ? "names the person" : whoseWords(mark.whose);

export const marksWords = (marks: FieldMarks | undefined): string[] =>
	Object.entries(marks ?? {}).map(
		([at, mark]) => `${at === WHOLE ? "whole" : at} ${markWords(mark)}`,
	);

export function fieldMarkWords(
	marks: FieldMarks | undefined,
	name: string,
): string | undefined {
	const words = Object.entries(marks ?? {}).flatMap(([at, mark]) => {
		if (at === name) return [markWords(mark)];
		const rest = at.slice(name.length);
		return at.startsWith(name) && /^[.[]/.test(rest)
			? [`${rest.replace(/^\./, "")} ${markWords(mark)}`]
			: [];
	});
	return words.length === 0 ? undefined : words.join("; ");
}
