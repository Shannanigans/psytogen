import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { FEATURES, NOT_A_WORD, WORDS } from "./said.mjs";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..");
const INSTALLED = realpathSync(join(SITE, "node_modules/@psytogen/cli"));
const REFERENCE = join(INSTALLED, "reference");
const OUT = join(SITE, "clients/web/src/printed");

/** What a sentence may add to the paragraph it shortens. */
const JOINING = new Set(
	"a an the and or of to in on by for with from at as is are it its that which so".split(
		" ",
	),
);

const read = (file) => readFileSync(join(REFERENCE, file), "utf8");
const listed = (directory) =>
	readdirSync(join(REFERENCE, directory))
		.filter((file) => file.endsWith(".md"))
		.map((file) => `${directory}/${file}`);
const onOneLine = (text) => text.replace(/\s+/g, " ").trim();
const plain = (text) =>
	onOneLine(text.replace(/\]\([^)]*\)/g, "]").replace(/[*[\]]/g, ""));

/** A word as it is compared: `answering`, `answers` and `answer` are one. */
const stemOf = (word) =>
	word.length > 4 ? word.replace(/(?:ing|ed|es|s|e)$/, "") : word;
const wordsOf = (text) =>
	(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(stemOf);
const JOINS = new Set([...JOINING].map(stemOf));

/** The most words a sentence may leave out in a row: further apart, they are no longer one passage. */
const LEFT_OUT = 25;

function shortens(sentence, paragraph) {
	const source = wordsOf(paragraph);
	let ends;
	for (const word of wordsOf(sentence)) {
		if (JOINS.has(word)) continue;
		ends = source.flatMap((other, at) =>
			other === word &&
			(ends === undefined ||
				ends.some((end) => end < at && at - end - 1 <= LEFT_OUT))
				? [at]
				: [],
		);
		if (ends.length === 0) return false;
	}
	return true;
}

const slugOf = (heading) =>
	heading
		.replaceAll("`", "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s_-]/gu, "")
		.replaceAll(" ", "-");

function paragraphsOf(file) {
	let under;
	return read(file)
		.split(/\n\s*\n|\n(?=#+ |- )/)
		.flatMap((block) => {
			const heading = /^## (.*)$/m.exec(block)?.[1];
			if (heading !== undefined) under = slugOf(heading);
			return [{ text: plain(block), under }];
		});
}

const problems = [];

function passage(file, sentence) {
	const found = paragraphsOf(file).find(({ text }) => shortens(sentence, text));
	if (found === undefined)
		problems.push(
			`${file}: no one paragraph holds, in its order, "${sentence}"`,
		);
	return found;
}

const indexed = new Map(
	[...read("README.md").matchAll(/^- \[([^\]]+)\]\(([^)]+)\)/gm)].map(
		([, label, file]) => [file, onOneLine(label)],
	),
);

function nameOf(file) {
	const label = indexed.get(file);
	if (label === undefined) throw new Error(`${file}: not in the index`);
	if (file.startsWith("commands/")) return label;
	const name = label.replace(/^a project's /, "");
	return name[0].toUpperCase() + name.slice(1);
}

const lineOf = (file) =>
	paragraphsOf("README.md").find(({ text }) =>
		text.startsWith(`- ${indexed.get(file)}`),
	)?.text ?? "";

function features() {
	const files = [...listed("commands"), ...listed("topics")];
	const said = FEATURES.flatMap(({ entries }) => Object.keys(entries));
	const twice = said.filter((file, i) => said.indexOf(file) !== i);
	const lacking = files.filter((file) => !said.includes(file));
	const gone = said.filter((file) => !files.includes(file));
	for (const file of twice) problems.push(`${file}: said twice`);
	for (const file of lacking) problems.push(`${file}: has no sentence`);
	for (const file of gone) problems.push(`${file}: not in the reference`);
	return FEATURES.map(({ id, title, pages, entries }) => ({
		id,
		title,
		pages,
		entries: Object.entries(entries).map(([file, says]) => {
			if (!shortens(says, lineOf(file))) passage(file, says);
			return { file, name: nameOf(file), says };
		}),
	}));
}

/** The terms the reference defines: `A <term> is a …`, and those the service layer's topic sets in bold. */
function defined() {
	const found = new Map();
	const add = (term, file) =>
		found.set(term.toLowerCase().replaceAll("`", ""), file);
	for (const file of [...listed("commands"), ...listed("topics")])
		for (const { text } of paragraphsOf(file)) {
			if (text.startsWith("```")) continue;
			for (const [, term] of text.matchAll(
				/(?:^|[.:;] |- )[Aa]n? (`?[A-Za-z][A-Za-z' -]{1,28}?`?)(?:, [^,.]{1,60},)? is (?:an?|one) /g,
			))
				if (term.split(" ").length <= 3) add(term, file);
		}
	const layer = "topics/the-service-layer.md";
	for (const [, term] of read(layer).matchAll(
		/\b(?:[Aa]n?|[Tt]he)\s+\*\*([^*.]+)\*\*|\*\*the ([^*.]+)\*\*/g,
	))
		if (term !== undefined) add(onOneLine(term), layer);
	return found;
}

function vocabulary() {
	const words = WORDS.flatMap(({ words: held }) => held);
	const known = new Set([
		...words.map(({ word }) => word.toLowerCase().replaceAll("`", "")),
		...NOT_A_WORD,
	]);
	for (const [term, file] of defined())
		if (!known.has(term))
			problems.push(`${file} defines "${term}": on neither list`);
	return WORDS.map(({ id, title, words: held }) => ({
		id,
		title,
		words: held.map(({ id: own, word, file, says }) => {
			const under = passage(file, says)?.under;
			return { id: own, word, says, file, ...(under ? { under } : {}) };
		}),
	}));
}

/** What the reference says today; it throws where a sentence or a word no longer follows it. */
function passages() {
	const printed = {
		"features.json": features(),
		"vocabulary.json": vocabulary(),
	};
	if (problems.length > 0) throw new Error(problems.join("\n"));
	return printed;
}

export function printPassages() {
	mkdirSync(OUT, { recursive: true });
	for (const [name, value] of Object.entries(passages()))
		writeFileSync(join(OUT, name), `${JSON.stringify(value, null, "\t")}\n`);
	const formatted = spawnSync(
		"pnpm",
		["exec", "biome", "format", "--write", OUT],
		{ cwd: SITE, encoding: "utf8" },
	);
	if (formatted.status !== 0) throw new Error(formatted.stderr);
}

function checkPassages() {
	for (const [name, value] of Object.entries(passages())) {
		const held = JSON.parse(readFileSync(join(OUT, name), "utf8"));
		if (!isDeepStrictEqual(held, value))
			throw new Error(`${name}: not what node scripts/passages.mjs prints`);
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	if (process.argv[2] === "check") checkPassages();
	else {
		printPassages();
		process.stdout.write(`written: ${OUT}\n`);
	}
}
