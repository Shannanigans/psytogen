import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { LanguageVariant, SyntaxKind } from "typescript/unstable/ast";
import { createScanner } from "typescript/unstable/ast/scanner";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { parseSync } = createRequire(join(ROOT, "packages/mapper/package.json"))(
	"oxc-parser",
);

const PARSED = { sourceType: "module", astType: "ts" };
const CODE = /(?<!\.d)\.(?:tsx?|mts|cts|mjs|cjs|jsx?)$/;
const JSX = /\.[jt]sx$|\.[mc]?js$/;
const FORMS = [
	[
		/\.css$/,
		/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?<comment>\/\*[\s\S]*?\*\/)/g,
	],
	[/\.html$/, /(?<comment><!--[\s\S]*?-->)/g],
	[/\.sql$/, /^[ \t]*(?<comment>--.*)$/gm],
	[/\.prisma$/, /^[ \t]*(?<comment>\/\/.*)$/gm],
	[
		/\.(?:ya?ml|toml|sh)$|^\.env\.example$|^\.(?:git|docker)ignore$|^\.npmrc$|^Dockerfile$/,
		/^[ \t]*(?<comment>#(?!!).*)$/gm,
	],
];
const DIRECTIVES = [
	/^[ \t]*(?:\/\/|\/\*+|\*|#|--|<!--)?[ \t]*(?:@ts-|biome-ignore|eslint-|prettier-ignore|(?:v8|c8|istanbul) ignore|@vite-|@jsx|webpack\w+:|syntax=|\/\s*<(?:reference|amd-)|[@#]__\w+__|[@#]\s*source(?:Mapping)?URL=)/m,
	/^(?:\/\/|\/\*+|#|--|<!--)\s*psytogen:[\w-]+(?::[\w-]+)*\s*(?:\*\/|-->)?$/,
	/^\/\*!|@(?:license|preserve|vitest-environment)\b/,
];
const TEST =
	/\.(?:test|typetest|eval|parity|support)\.tsx?$|(?:^|\/)(?:test|guarantees|evals)\//;
const TEMPLATE = /(?:^|\/)templates\//;
const FIXTURE = /^packages\/[^/]+\/fixtures\//;
const SKIP = new Set(["node_modules", "dist", ".psytogen", "pnpm-lock.yaml"]);

const counted = (path) =>
	CODE.test(path) || FORMS.some(([form]) => form.test(basename(path)));

const blanked = (text) => text.replace(/[^\n]/g, " ");

function parse(path, text) {
	const plain = parseSync(path, text, PARSED);
	if (plain.errors.length === 0) return { source: text, parsed: plain };
	const source = text.replace(/\{\{([\w.-]+)\}\}/g, (_, slot) =>
		["$$", slot.replace(/\W/g, "_"), "$$"].join(""),
	);
	const parsed = parseSync(path, source, PARSED);
	if (parsed.errors.length > 0)
		throw new Error(`${path} does not parse: ${parsed.errors[0].message}`);
	return { source, parsed };
}

function visit(node, see) {
	if (Array.isArray(node)) for (const each of node) visit(each, see);
	else if (node !== null && typeof node === "object") {
		if (typeof node.type === "string") see(node);
		for (const key in node) visit(node[key], see);
	}
}

const onlyComments = (node) =>
	node?.type === "JSXExpressionContainer" &&
	node.expression.type === "JSXEmptyExpression";

export function read(path, text) {
	const comments = [];
	const at = (start, end, body = text.slice(start, end)) =>
		comments.push({
			start,
			end,
			directive: DIRECTIVES.some((form) => form.test(body)),
		});
	let made;
	if (CODE.test(path)) {
		made = parse(path, text);
		const holders = [];
		if (JSX.test(path))
			visit(made.parsed.program, (node) => {
				if (onlyComments(node)) holders.push(node);
			});
		for (const { start, end } of made.parsed.comments) {
			const holder = holders.find((h) => h.start <= start && end <= h.end);
			if (holder === undefined) at(start, end);
			else if (comments.at(-1)?.start !== holder.start)
				at(holder.start, holder.end, text.slice(start, end));
		}
	} else {
		const form = FORMS.find(([name]) => name.test(basename(path)));
		if (form === undefined) throw new Error(`${path} is of no form it reads`);
		for (const match of text.matchAll(form[1])) {
			const comment = match.groups.comment;
			if (comment === undefined) continue;
			const start = match.index + match[0].length - comment.length;
			at(start, start + comment.length);
		}
	}
	let bare = "";
	let last = 0;
	for (const { start, end } of comments) {
		bare += text.slice(last, start) + blanked(text.slice(start, end));
		last = end;
	}
	bare += text.slice(last);
	const holding = new Set();
	for (const { start, end, directive } of comments) {
		if (directive) continue;
		const first = text.slice(0, start).split("\n").length;
		text
			.slice(start, end)
			.split("\n")
			.forEach((line, i) => {
				if (line.trim() !== "") holding.add(first + i);
			});
	}
	const lines = [...holding];
	const code = bare.split("\n").filter((line) => line.trim() !== "").length;
	return { text, made, comments, bare, lines, code };
}

function wholeOf(program, text) {
	const whole = new Map();
	const take = (node, form, body) =>
		whole.set(node.start, { end: node.end, form, body });
	visit(program, (node) => {
		if (onlyComments(node)) take(node, "comments", "");
		else if (node.type === "JSXText")
			take(node, "text", rendered(text.slice(node.start, node.end)));
		else if (node.type === "TemplateElement" || node.type === "Literal")
			take(node, "literal", text.slice(node.start, node.end));
	});
	return whole;
}

function rendered(text) {
	const lines = text.split(/\r?\n/);
	return lines
		.map((line, i) => {
			const from = i === 0 ? line : line.replace(/^[ \t]+/, "");
			return i === lines.length - 1 ? from : from.replace(/[ \t]+$/, "");
		})
		.filter((line) => line !== "")
		.join(" ");
}

const COMMENT = new Set([
	SyntaxKind.SingleLineCommentTrivia,
	SyntaxKind.MultiLineCommentTrivia,
]);
const BLANK = new Set([SyntaxKind.NewLineTrivia, SyntaxKind.WhitespaceTrivia]);

function tokensOf(path, { text, made, comments }) {
	const { source } = made;
	const whole = wholeOf(made.parsed.program, text);
	const scanner = createScanner(false, LanguageVariant.JSX, source);
	const waiting = comments.filter((c) => c.directive);
	const tokens = [];
	const directives = [];
	const seen = [];
	let afterText = false;
	const placeUpTo = (pos) => {
		while (waiting.length > 0 && waiting[0].start < pos) {
			const { start, end } = waiting.shift();
			directives.push(`${tokens.length} ${text.slice(start, end)}`);
		}
	};
	for (let pos = 0; pos < source.length; ) {
		const taken = whole.get(pos);
		if (taken !== undefined && taken.end > pos) {
			if (taken.body !== "") {
				placeUpTo(pos);
				if (taken.form === "text" && afterText)
					tokens.push(tokens.pop() + taken.body);
				else tokens.push(taken.body);
				afterText = taken.form === "text";
			}
			pos = taken.end;
			scanner.resetTokenState(pos);
			continue;
		}
		const kind = scanner.scan();
		const start = scanner.getTokenStart();
		pos = scanner.getTokenEnd();
		if (COMMENT.has(kind)) seen.push(start);
		else if (!BLANK.has(kind)) {
			placeUpTo(start);
			tokens.push(text.slice(start, pos));
			afterText = false;
		}
	}
	placeUpTo(Number.POSITIVE_INFINITY);
	const parsed = comments
		.map((c) => c.start)
		.filter((start) => whole.get(start)?.form !== "comments");
	if (seen.join() !== parsed.join())
		throw new Error(
			`${path}: the scanner and the parser read different comments, ${seen.length} and ${parsed.length}`,
		);
	return { tokens, directives };
}

const treeOf = (program) =>
	JSON.stringify(program, (key, value) => {
		if (key === "start" || key === "end") return undefined;
		if (typeof value === "bigint") return `${value}n`;
		if (key !== "children" || !Array.isArray(value)) return value;
		const children = [];
		for (const child of value) {
			if (onlyComments(child)) continue;
			if (child.type !== "JSXText") children.push(child);
			else if (typeof children.at(-1) === "string")
				children.push(children.pop() + rendered(child.raw));
			else if (rendered(child.raw) !== "") children.push(rendered(child.raw));
		}
		return children;
	});

export function difference(path, before, after) {
	if (!CODE.test(path)) return "of a form whose tokens it does not read";
	const [was, is] = [before, after].map((text) => {
		const file = read(path, text);
		return { ...tokensOf(path, file), tree: treeOf(file.made.parsed.program) };
	});
	for (const what of ["tokens", "directives"]) {
		const at = Array.from(
			{ length: Math.max(was[what].length, is[what].length) },
			(_, i) => i,
		).find((i) => was[what][i] !== is[what][i]);
		if (at !== undefined)
			return `${what} differ at ${at}: ${was[what][at]} is now ${is[what][at]}`;
	}
	return was.tree === is.tree ? undefined : "the syntax tree differs";
}

function filesUnder(path) {
	if (statSync(path).isFile()) return counted(path) ? [path] : [];
	return readdirSync(path, { withFileTypes: true })
		.filter((entry) => !SKIP.has(entry.name))
		.sort((a, b) => (a.name < b.name ? -1 : 1))
		.flatMap((entry) => {
			const at = join(path, entry.name);
			if (entry.isDirectory()) return filesUnder(at);
			return entry.isFile() && counted(at) ? [at] : [];
		});
}

const shown = (root, path) => relative(root, path).split(sep).join("/");

export function countedFiles(root = ROOT) {
	const packages = join(root, "packages");
	const under = readdirSync(packages).flatMap((name) =>
		statSync(join(packages, name)).isDirectory()
			? readdirSync(join(packages, name))
					.filter((part) => part !== "fixtures" && !SKIP.has(part))
					.flatMap((part) => filesUnder(join(packages, name, part)))
			: [],
	);
	const own = readdirSync(root, { withFileTypes: true })
		.filter(
			(entry) => entry.isFile() && !SKIP.has(entry.name) && counted(entry.name),
		)
		.map((entry) => join(root, entry.name));
	const beside = ["scripts", ".github"]
		.map((name) => join(root, name))
		.filter((path) => existsSync(path))
		.flatMap(filesUnder);
	return [...under, ...beside, ...own].map((path) => shown(root, path));
}

function fixtureFiles(root) {
	return readdirSync(join(root, "packages"))
		.map((name) => join(root, "packages", name, "fixtures"))
		.filter((path) => existsSync(path))
		.flatMap(filesUnder)
		.map((path) => shown(root, path))
		.filter((path) => CODE.test(path));
}

export function numbers(root = ROOT) {
	const all = {};
	for (const path of [...countedFiles(root), ...fixtureFiles(root)]) {
		const [top, name] = path.split("/");
		const part = FIXTURE.test(path)
			? "fixtures"
			: TEMPLATE.test(path)
				? "templates"
				: TEST.test(path)
					? "tests"
					: "source";
		const { lines, code } = read(path, readFileSync(join(root, path), "utf8"));
		const owner = top === "packages" ? name : top === "scripts" ? top : "root";
		all[owner] ??= {};
		all[owner][part] ??= { comments: 0, code: 0 };
		all[owner][part].comments += lines.length;
		all[owner][part].code += code;
	}
	return all;
}

function unitsOf(path, text) {
	const { comments, bare } = read(path, text);
	const units = [];
	for (const { start, end, directive } of comments) {
		if (directive) continue;
		const from = text.lastIndexOf("\n", start - 1) + 1;
		const to =
			text.indexOf("\n", end) === -1 ? text.length : text.indexOf("\n", end);
		const own = bare.slice(from, to).trim() === "";
		const last = units.at(-1);
		if (
			own &&
			last?.own &&
			text.slice(start, start + 2) === "//" &&
			text.slice(last.start, last.start + 2) === "//" &&
			/^\n[ \t]*$/.test(text.slice(last.end, start))
		)
			last.end = end;
		else units.push({ start, end, own });
	}
	const ids = new Map();
	return units.map((unit) => {
		const body = text.slice(unit.start, unit.end).replace(/\n[ \t]+/g, "\n");
		const next = bare
			.slice(unit.end)
			.split("\n")
			.find((line) => line.trim());
		const from = bare.lastIndexOf("\n", unit.start - 1) + 1;
		const stands = unit.own ? (next ?? "") : bare.slice(from).split("\n", 1)[0];
		const hash = createHash("sha256")
			.update([path, body, stands.trim()].join("\0"))
			.digest("hex")
			.slice(0, 8);
		const nth = (ids.get(hash) ?? 0) + 1;
		ids.set(hash, nth);
		return {
			...unit,
			id: nth === 1 ? hash : `${hash}-${nth}`,
			line: text.slice(0, unit.start).split("\n").length,
			body,
			stands: stands.trim(),
		};
	});
}

function without(text, unit, instead) {
	const from = text.lastIndexOf("\n", unit.start - 1) + 1;
	const indent = text.slice(from, unit.start);
	if (instead !== undefined)
		return (
			text.slice(0, unit.start) +
			instead.replace(/\n/g, `\n${indent}`) +
			text.slice(unit.end)
		);
	const after = text.slice(unit.end);
	if (unit.own)
		return text.slice(0, from) + after.replace(/^[^\n]*(?:\n|$)/, "");
	const before = text.slice(0, unit.start);
	const gone = text.slice(unit.start, unit.end);
	if (/^[ \t]*(?:\n|$)/.test(after)) return before.trimEnd() + after;
	return before + (gone.includes("\n") ? "\n" : " ") + after.trimStart();
}

const files = (paths) =>
	paths.length === 0
		? countedFiles()
		: paths.flatMap((path) =>
				filesUnder(resolve(ROOT, path)).map((each) => shown(ROOT, each)),
			);
const textOf = (path) => readFileSync(join(ROOT, path), "utf8");

function printNumbers() {
	for (const [name, parts] of Object.entries(numbers()))
		for (const [part, { comments, code }] of Object.entries(parts))
			console.log(
				`${name} ${part}: ${comments} comment lines to ${code} of code, ${((100 * comments) / (comments + code)).toFixed(2)} in 100`,
			);
}

function list(paths) {
	for (const path of files(paths)) {
		const units = unitsOf(path, textOf(path));
		if (units.length > 0) console.log(`\n== ${path}`);
		for (const { id, line, body, stands } of units)
			console.log(`${id} ${line}\n${body}\n> ${stands}`);
	}
}

function remove(paths, keepFile) {
	const keep = JSON.parse(readFileSync(keepFile, "utf8"));
	const unused = new Set(Object.keys(keep));
	const written = [];
	const left = [];
	const problems = [];
	let kept = 0;
	let removed = 0;
	for (const path of files(paths)) {
		const before = textOf(path);
		const units = unitsOf(path, before);
		if (units.length > 0 && !CODE.test(path)) {
			left.push(`${path}: ${units.length} comments`);
			for (const { id } of units) unused.delete(id);
			continue;
		}
		let after = before;
		for (const unit of units.reverse()) {
			const entry = keep[unit.id];
			unused.delete(unit.id);
			if (entry === undefined) removed++;
			else kept++;
			if (entry === undefined || entry.text !== undefined)
				after = without(after, unit, entry?.text);
		}
		if (after === before) continue;
		const problem = difference(path, before, after);
		if (problem === undefined) written.push([path, after]);
		else problems.push(`${path}: ${problem}`);
	}
	for (const id of unused) problems.push(`${id}: kept, and no comment's`);
	for (const line of left) console.log(`not touched, it cannot prove ${line}`);
	if (problems.length > 0) throw new Error(problems.join("\n"));
	for (const [path, after] of written) writeFileSync(join(ROOT, path), after);
	console.log(
		`${removed} comments removed, ${kept} kept, ${written.length} files written`,
	);
}

function git(...args) {
	const done = spawnSync("git", args, {
		cwd: ROOT,
		encoding: "utf8",
		maxBuffer: 1 << 28,
	});
	if (done.status !== 0) throw new Error(done.stderr.trim());
	return done.stdout;
}

function prove(ref, paths) {
	const examined = files(paths).filter((path) => CODE.test(path));
	const changed = git(
		"diff",
		"--no-renames",
		"--name-status",
		ref,
		"--",
		...paths,
	)
		.split("\n")
		.filter(Boolean)
		.map((line) => line.split("\t"));
	const untracked = git("ls-files", "-o", "--exclude-standard", "--", ...paths);
	for (const path of untracked.split("\n").filter(Boolean))
		changed.push(["A", path]);
	const problems = [];
	let tokens = 0;
	let directives = 0;
	for (const path of examined) {
		const { tokens: t, directives: d } = tokensOf(
			path,
			read(path, textOf(path)),
		);
		tokens += t.length;
		directives += d.length;
	}
	for (const [status, path] of changed) {
		const problem =
			status === "M"
				? difference(path, git("show", `${ref}:${path}`), textOf(path))
				: `is ${status === "A" ? "new" : "gone"}`;
		if (problem !== undefined) problems.push(`${path}: ${problem}`);
	}
	console.log(
		`${examined.length} files examined, ${tokens} tokens and ${directives} directives in them; ${changed.length} changed since ${ref}, ${changed.length - problems.length} of them in comments alone`,
	);
	if (problems.length > 0) throw new Error(problems.join("\n"));
}

const USAGE = `node scripts/comments.mjs                                   each package's comment lines
node scripts/comments.mjs list [<path>...]                  each comment, its id and the code it stands by
node scripts/comments.mjs remove <keep.json> <path>...      removes each comment <keep.json> does not name
node scripts/comments.mjs prove <ref> [<path>...]           nothing but comments differs from <ref>`;

if (import.meta.main) {
	const [command, ...rest] = process.argv.slice(2);
	try {
		if (command === undefined) printNumbers();
		else if (command === "list") list(rest);
		else if (command === "remove" && rest.length > 1)
			remove(rest.slice(1), rest[0]);
		else if (command === "prove" && rest.length > 0)
			prove(rest[0], rest.slice(1));
		else throw new Error(USAGE);
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
