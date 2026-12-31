export function shellWord(word: string): string {
	return /^[A-Za-z0-9_./-]+$/.test(word)
		? word
		: `'${word.replaceAll("'", "'\\''")}'`;
}

export const RECIPE = "psytogen-recipe.txt";

export const RECIPE_HEAD =
	"# The psytogen commands that wrote this project: pnpm psytogen the-add-commands --help";

const SHELL_TEXT = /["$`;|&<>(){}*?[\]~!#]/;

export function recipeWords(line: string): string[] | undefined {
	if (line.includes("\0")) return undefined;
	const words: string[] = [];
	let word: string | undefined;
	for (let at = 0; at < line.length; at += 1) {
		const ch = line[at] as string;
		if (ch === " " || ch === "\t") {
			if (word !== undefined) words.push(word);
			word = undefined;
		} else if (ch === "'") {
			const end = line.indexOf("'", at + 1);
			if (end < 0) return undefined;
			word = (word ?? "") + line.slice(at + 1, end);
			at = end;
		} else if (ch === "\\") {
			const next = line[at + 1];
			if (next === undefined) return undefined;
			word = (word ?? "") + next;
			at += 1;
		} else if (SHELL_TEXT.test(ch)) {
			return undefined;
		} else {
			word = (word ?? "") + ch;
		}
	}
	if (word !== undefined) words.push(word);
	return words;
}

export type RecipeCommand = {
	readonly line: number;
	readonly text: string;
	readonly release: string;
	readonly words: readonly string[];
};

export function recipeCommands(
	text: string,
): { readonly commands: RecipeCommand[] } | { readonly unread: number } {
	const commands: RecipeCommand[] = [];
	const lines = text.split(/\r?\n/);
	for (const [index, line] of lines.entries()) {
		if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
		const [release, ...words] = recipeWords(line) ?? [];
		if (release === undefined || words.length === 0) {
			return { unread: index + 1 };
		}
		commands.push({ line: index + 1, text: line, release, words });
	}
	return { commands };
}
