import type { Manifest } from "./manifest.js";
import { compareText } from "./text.js";

export const ANYONE = "anyone";
export const NO_ONE = "no one";
export const CUSTOM = "custom rule";

/** `S` signed in, `R:` a role, `F:` the caller's id equals the record's key, `D:` the key is set,
 * `B:` it is true, `L:` an address of the caller's is in its list. */
export type Formula =
	| boolean
	| { atom: string }
	| { and: Formula[] }
	| { or: Formula[] };

export const atom = (name: string): Formula => ({ atom: name });

export function and(...fs: Formula[]): Formula {
	const kept: Formula[] = [];
	for (const f of fs) {
		if (f === false) return false;
		if (f === true) continue;
		if (typeof f === "object" && "and" in f) kept.push(...f.and);
		else kept.push(f);
	}
	if (kept.length === 0) return true;
	return kept.length === 1 ? (kept[0] as Formula) : { and: kept };
}

export function or(...fs: Formula[]): Formula {
	const kept: Formula[] = [];
	for (const f of fs) {
		if (f === true) return true;
		if (f === false) continue;
		if (typeof f === "object" && "or" in f) kept.push(...f.or);
		else kept.push(f);
	}
	if (kept.length === 0) return false;
	return kept.length === 1 ? (kept[0] as Formula) : { or: kept };
}

function atomsOf(f: Formula, out: Set<string>): Set<string> {
	if (typeof f === "boolean") return out;
	if ("atom" in f) out.add(f.atom);
	else for (const g of "and" in f ? f.and : f.or) atomsOf(g, out);
	return out;
}

function holds(f: Formula, at: ReadonlyMap<string, boolean>): boolean {
	if (typeof f === "boolean") return f;
	if ("atom" in f) return at.get(f.atom) === true;
	if ("and" in f) return f.and.every((g) => holds(g, at));
	return f.or.some((g) => holds(g, at));
}

function possible(at: ReadonlyMap<string, boolean>): boolean {
	let roles = 0;
	for (const [name, value] of at) {
		if (!value) continue;
		if (name.startsWith("R:")) {
			roles += 1;
			if (at.get("S") === false) return false;
		}
		if (name.startsWith("L:") && at.get("S") === false) return false;
		if (name.startsWith("F:")) {
			if (at.get("S") === false) return false;
			if (at.get(`D:${name.slice(2)}`) === false) return false;
		}
		if (name.startsWith("B:") && at.get(`D:${name.slice(2)}`) === false) {
			return false;
		}
	}
	return roles <= 1;
}

const MOST_ATOMS = 12;

const WORD_ORDER = [
	"signed-in",
	"owner",
	"starter",
	"agents",
	"listed callers",
];

function wordOf(name: string): string | undefined {
	const bare = name.replace(/@\d+$/, "");
	if (bare === "S") return "signed-in";
	if (bare === "F:owner") return "owner";
	if (bare === "F:starter") return "starter";
	if (bare === "B:agent") return "agents";
	if (bare === "L:callers") return "listed callers";
	if (name.startsWith("R:")) {
		const role = name.slice(2);
		return role !== "" && !/\s/.test(role) ? `role:${role}` : undefined;
	}
	return undefined;
}

function wordRank(word: string): number {
	const at = WORD_ORDER.indexOf(word);
	return at === -1 ? WORD_ORDER.length : at;
}

function compareWords(a: string, b: string): number {
	return wordRank(a) - wordRank(b) || (a < b ? -1 : a > b ? 1 : 0);
}

export function admitsOf(f: Formula): string {
	const names = [...atomsOf(f, new Set())];
	if (names.length > MOST_ATOMS) return CUSTOM;
	for (const name of [...names]) {
		const key = name.slice(2);
		if (
			(name.startsWith("F:") || name.startsWith("B:")) &&
			!names.includes(`D:${key}`)
		) {
			names.push(`D:${key}`);
		}
		if (
			name.startsWith("R:") ||
			name.startsWith("F:") ||
			name.startsWith("L:")
		) {
			if (!names.includes("S")) names.push("S");
		}
	}
	const callers: Map<string, boolean>[] = [];
	for (let bits = 0; bits < 1 << names.length; bits += 1) {
		const at = new Map(names.map((n, i) => [n, (bits & (1 << i)) !== 0]));
		if (possible(at)) callers.push(at);
	}
	const truth = callers.map((at) => holds(f, at));
	if (truth.every((t) => t)) return ANYONE;
	if (truth.every((t) => !t)) return NO_ONE;
	const words = names
		.map((n) => [n, wordOf(n)] as const)
		.filter((x): x is readonly [string, string] => x[1] !== undefined);
	if (new Set(words.map(([, w]) => w)).size !== words.length) return CUSTOM;
	for (let size = 1; size <= words.length; size += 1) {
		for (const chosen of subsets(words, size)) {
			const g = or(...chosen.map(([n]) => atom(n)));
			if (callers.every((at, i) => holds(g, at) === truth[i])) {
				return chosen
					.map(([, w]) => w)
					.sort(compareWords)
					.join(" or ");
			}
		}
	}
	return CUSTOM;
}

function* subsets<T>(items: readonly T[], size: number): Generator<T[]> {
	if (size === 0) {
		yield [];
		return;
	}
	for (let i = 0; i <= items.length - size; i += 1) {
		for (const rest of subsets(items.slice(i + 1), size - 1)) {
			yield [items[i] as T, ...rest];
		}
	}
}

export function compareAccess(a: string, b: string): number {
	const rank = (x: string) => (x === ANYONE ? 0 : x === "signed-in" ? 1 : 2);
	return rank(a) - rank(b) || compareText(a, b);
}

export function narrower(access: string, admits: string): boolean {
	if (admits === ANYONE) return false;
	if (admits === NO_ONE || admits === CUSTOM || access === ANYONE) return true;
	const words = admits.split(" or ");
	if (words.includes("signed-in")) return false;
	return !(access.startsWith("role:") && words.includes(access));
}

export const ACTED_FOR = "the person it acts for";

export const isRung = (rung: string): boolean => /^(user|role):./s.test(rung);

const AS_PERSON = ["owner", "starter", "listed callers"];

export function approversWords(
	admits: string | undefined,
	named: boolean,
	actsFor: "sender" | "itself",
): string {
	const person = actsFor === "sender" ? [ACTED_FOR] : [];
	const alone = person[0] ?? NO_ONE;
	if (!named) return alone;
	if (admits === undefined || admits === CUSTOM) return CUSTOM;
	if (admits === NO_ONE) return NO_ONE;
	const words = admits.split(" or ");
	if (admits === ANYONE || words.includes("signed-in")) return alone;
	const may = [
		...(words.some((w) => AS_PERSON.includes(w)) ? person : []),
		...words.filter((w) => w.startsWith("role:")),
	];
	return may.length === 0 ? NO_ONE : may.join(" or ");
}

export function accessAdmits(
	access: string,
	admits: string | undefined,
): string {
	return admits === undefined || !narrower(access, admits)
		? access
		: `${access} admits ${admits}`;
}

export function admitsByOffer(
	manifest: Pick<Manifest, "modules">,
): (offers: string | undefined) => string | undefined {
	const by = new Map<string, string | undefined>(
		manifest.modules.flatMap((m) =>
			(m.services ?? []).map((v) => [`${v.module}.${v.name}`, v.admits]),
		),
	);
	return (offers) => (offers === undefined ? undefined : by.get(offers));
}
