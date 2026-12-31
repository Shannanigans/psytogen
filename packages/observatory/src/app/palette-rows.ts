import { type Act, SCREENS, type Screen } from "../frame.js";
import { CARD_KINDS, partName, SELECTABLE_GROUPS } from "../kinds.js";
import type { MapPlaced } from "../map-answers.js";
import { STRIP, stripWord } from "./instances.js";
import { type Bound, faces, keyOf } from "./keys.js";
import { MODES, type Mode } from "./look.js";
import { CLIENT, moduleLanes, SYSTEM } from "./map-panel.js";
import { drawsScreen } from "./source.js";

export type PaletteGo =
	| { readonly to: "screen"; readonly screen: Screen }
	| { readonly to: "act"; readonly act: Act; readonly press: string }
	| { readonly to: "mode"; readonly mode: Mode }
	| { readonly to: "card"; readonly id: string }
	| { readonly to: "flow"; readonly name: string }
	| { readonly to: "eval"; readonly name: string }
	| { readonly to: "instance"; readonly id: string };

export type PaletteRow = {
	readonly group: string;
	readonly kind: string;
	readonly label: string;
	readonly hint: string;
	readonly go: PaletteGo;
};

export type Matched = { readonly row: PaletteRow; readonly at: number[] };

export const PALETTE_ROWS = 60;

const INSTANCE_ID = /^\S+:\S+$/;

const WORD_START = /[.:/ _-]/;

const typed = (press: string): boolean =>
	[...press].length === 1 || press === "space";

const hinted = (press: string): string => faces(press).join(" ");

export function matched(
	query: string,
	text: string,
): { score: number; at: number[] } | undefined {
	const t = text.toLowerCase();
	const at: number[] = [];
	let score = 0;
	let from = 0;
	let last = -2;
	for (const c of query.toLowerCase()) {
		const i = t.indexOf(c, from);
		if (i < 0) return undefined;
		score += i === last + 1 ? 3 : 1;
		if (i === 0 || WORD_START.test(t[i - 1] ?? "")) score += 2;
		at.push(i);
		last = i;
		from = i + 1;
	}
	return { score: score - t.length * 0.01, at };
}

export type PaletteSources = {
	readonly screen: Screen;
	readonly keys: readonly Bound[];
	readonly offered: (act: Act) => boolean;
	readonly placed?: MapPlaced | undefined;
	readonly evals?: readonly string[] | undefined;
	readonly cardsAlone?: boolean;
};

export function paletteRows(sources: PaletteSources): PaletteRow[] {
	const { screen, keys, offered, placed } = sources;
	const model = placed?.model;
	const cards: PaletteRow[] = [
		...(model?.cards ?? []).map((c) => ({
			group: "Cards",
			kind: CARD_KINDS[c.kind].title,
			label: partName(c),
			hint: c.module ?? "",
			go: { to: "card", id: c.id } as const,
		})),
		...(model?.groups ?? [])
			.filter((g) => SELECTABLE_GROUPS.has(g.kind))
			.map((g) => ({
				group: "Cards",
				kind: g.kind === "client" ? CLIENT : SYSTEM,
				label: g.title,
				hint: "",
				go: { to: "card", id: g.id } as const,
			})),
	];
	if (sources.cardsAlone === true) return cards;
	const listed = (k: Bound) =>
		(k.press.length === 1 || k.synonyms === true) &&
		typed(k.press[0] ?? "") &&
		!("right" in k) &&
		!SCREENS.some((s) => s.path === k.act) &&
		offered(k.act);
	const act =
		(group: string) =>
		(k: Bound): PaletteRow => ({
			group,
			kind: k.act.replaceAll("-", " "),
			label: k.help,
			hint: hinted(k.press[0] ?? ""),
			go: { to: "act", act: k.act, press: k.press[0] ?? "" },
		});
	const title = SCREENS.find((s) => s.path === screen)?.title ?? screen;
	const lanes =
		placed !== undefined &&
		offered("module") &&
		keys.some((k) => k.act === "module" && k.on === screen)
			? moduleLanes(placed.model, placed.placement).slice(0, 9)
			: [];
	const states =
		offered("state") && keys.some((k) => k.act === "state" && k.on === screen)
			? STRIP
			: [];
	const own: PaletteRow[] = [
		...keys.filter((k) => k.on === screen && listed(k)).map(act(title)),
		...states.map((chosen, i) => ({
			group: title,
			kind: "state",
			label: `State ${stripWord(chosen)}`,
			hint: String(i),
			go: { to: "act", act: "state", press: String(i) } as const,
		})),
		...lanes.map((l, i) => ({
			group: title,
			kind: "module",
			label: `Module ${l.title}`,
			hint: String(i + 1),
			go: { to: "act", act: "module", press: String(i + 1) } as const,
		})),
	];
	const goTo: PaletteRow[] = SCREENS.filter((s) => s.place !== "inside")
		.filter((s) => drawsScreen(s.path))
		.map((s) => ({
			group: "Go to",
			kind: "screen",
			label: s.title,
			hint: hinted(keyOf(s.path)),
			go: { to: "screen", screen: s.path } as const,
		}));
	const choose: PaletteRow[] = [
		...keys
			.filter((k) => k.on === "everywhere" && listed(k))
			.flatMap((k) =>
				k.act === "mode"
					? MODES.map((m) => ({
							group: "Choose",
							kind: "light or dark",
							label: m.name,
							hint: hinted(k.press[0] ?? ""),
							go: { to: "mode", mode: m.mode } as const,
						}))
					: [act("Choose")(k)],
			),
		...keys
			.filter((k) => k.act === "settings")
			.map((k) => ({
				group: "Choose",
				kind: "theme",
				label: k.help,
				hint: hinted(keyOf(k.act)),
				go: { to: "screen", screen: "settings" } as const,
			})),
	];
	const flows: PaletteRow[] = (model?.cards ?? [])
		.filter((c) => c.kind === "flow" && drawsScreen("flows"))
		.map((c) => ({
			group: "Flows",
			kind: "diagram",
			label: c.name,
			hint: "Flows",
			go: { to: "flow", name: c.name } as const,
		}));
	const evals: PaletteRow[] = (sources.evals ?? []).map((name) => ({
		group: "Evals",
		kind: "eval",
		label: name,
		hint: "Evals",
		go: { to: "eval", name } as const,
	}));
	const first =
		screen === "flows" ? flows : screen === "evals" ? evals : undefined;
	return [
		...own,
		...(first ?? []),
		...goTo,
		...choose,
		...cards,
		...(first === flows ? [] : flows),
		...(first === evals ? [] : evals),
	];
}

export function narrowed(
	rows: readonly PaletteRow[],
	query: string,
	instances: boolean,
): { shown: Matched[]; matching: number } {
	const q = query.trim();
	const kept = rows
		.map((row) => ({
			row,
			m: q === "" ? { score: 0, at: [] } : matched(q, row.label),
		}))
		.filter(
			(x): x is { row: PaletteRow; m: { score: number; at: number[] } } =>
				x.m !== undefined,
		)
		.sort((a, b) => b.m.score - a.m.score);
	const byId: Matched[] =
		instances && INSTANCE_ID.test(q)
			? [
					{
						row: {
							group: "Instance",
							kind: "instance",
							label: q,
							hint: "by its id",
							go: { to: "instance", id: q },
						},
						at: [],
					},
				]
			: [];
	const all = [...byId, ...kept.map((x) => ({ row: x.row, at: x.m.at }))];
	return { shown: all.slice(0, PALETTE_ROWS), matching: all.length };
}
