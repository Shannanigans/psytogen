import text from "../printed/vocabulary.json?raw";

export interface Entry {
	readonly id: string;
	readonly word: string;
	readonly says: string;
	readonly file: string;
	readonly under?: string;
}

export interface Group {
	readonly id: string;
	readonly title: string;
	readonly words: readonly Entry[];
}

export const VOCABULARY: readonly Group[] = JSON.parse(text);

export const WORDS = VOCABULARY.flatMap(({ words }) => words);
