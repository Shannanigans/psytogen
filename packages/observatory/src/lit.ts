import {
	CONNECTOR_KINDS,
	type Connector,
	laneOfModule,
	type MapModel,
	onSelection,
	SELECTABLE_GROUPS,
	type SelectionFollows,
} from "./kinds.js";

export type Lit = {
	readonly cards: ReadonlySet<string>;
	readonly connectors: ReadonlySet<string>;
};

export const NOTHING_LIT: Lit = { cards: new Set(), connectors: new Set() };

type Direction = {
	readonly marks: SelectionFollows;
	readonly blocks: SelectionFollows;
	readonly fromTheSelectionAlone: ReadonlySet<SelectionFollows>;
	readonly endsThere: ReadonlySet<SelectionFollows>;
};

const DOWN: Direction = {
	marks: "reads",
	blocks: "feeds",
	fromTheSelectionAlone: new Set(["from a table"]),
	endsThere: new Set(["one step", "from a table", "to a gateway"]),
};

const UP: Direction = {
	marks: "feeds",
	blocks: "reads",
	fromTheSelectionAlone: new Set(["from a table", "to a gateway"]),
	endsThere: new Set(["one step", "from a table"]),
};

export function membersOf(model: MapModel, id: string): string[] {
	return model.groups.some((g) => g.id === id && SELECTABLE_GROUPS.has(g.kind))
		? model.cards.filter((c) => c.group === id).map((c) => c.id)
		: [];
}

export function litBy(model: MapModel, id: string): Lit {
	const store = model.stores.find((s) => s.id === id);
	if (store !== undefined) {
		const tables = new Set(store.tables);
		return {
			cards: tables,
			connectors: new Set(
				model.connectors
					.filter((c) => c.kind === "relation" && tables.has(c.from))
					.map((c) => c.id),
			),
		};
	}
	const members = membersOf(model, id);
	if (members.length > 0) {
		const each = members.map((g) => litBy(model, g));
		return {
			cards: new Set([...members, ...each.flatMap((l) => [...l.cards])]),
			connectors: new Set(each.flatMap((l) => [...l.connectors])),
		};
	}
	const out = new Map<string, Connector[]>();
	const into = new Map<string, Connector[]>();
	const kinds = new Map(model.cards.map((c) => [c.id, c.kind]));
	for (const c of model.connectors) {
		if (c.from !== id && c.to !== id && onSelection(c, (k) => kinds.get(k)))
			continue;
		out.set(c.from, [...(out.get(c.from) ?? []), c]);
		into.set(c.to, [...(into.get(c.to) ?? []), c]);
	}
	const cards = new Set<string>();
	const connectors = new Set<string>();
	const walk = (
		edges: ReadonlyMap<string, readonly Connector[]>,
		next: (c: Connector) => string,
		direction: Direction,
	) => {
		const seen = new Set([`false ${id}`]);
		const stack: (readonly [string, boolean])[] = [[id, false]];
		for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
			const [card, marked] = at;
			for (const c of edges.get(card) ?? []) {
				const follows = CONNECTOR_KINDS[c.kind].selection;
				if (marked && follows === direction.blocks) continue;
				if (direction.fromTheSelectionAlone.has(follows) && card !== id)
					continue;
				const to = next(c);
				connectors.add(c.id);
				cards.add(to);
				const key = `${follows === direction.marks} ${to}`;
				if (direction.endsThere.has(follows) || seen.has(key)) continue;
				seen.add(key);
				stack.push([to, follows === direction.marks]);
			}
		}
	};
	walk(out, (c) => c.to, DOWN);
	walk(into, (c) => c.from, UP);
	cards.delete(id);
	return { cards, connectors };
}

export function drawnOnSelection(model: MapModel): ReadonlySet<string> {
	const kinds = new Map(model.cards.map((c) => [c.id, c.kind]));
	return new Set(
		model.connectors
			.filter((c) => onSelection(c, (k) => kinds.get(k)))
			.map((c) => c.id),
	);
}

export function holdersOf(
	model: MapModel,
	lit: Lit,
	selected: string | undefined,
): ReadonlySet<string> {
	const held = new Set<string>();
	if (selected === undefined) return held;
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const laneOf = laneOfModule(model.lanes);
	const up = (id: string | undefined) => {
		for (let g = id; g !== undefined && !held.has(g); g = groups.get(g)?.within)
			held.add(g);
	};
	for (const id of [selected, ...lit.cards]) {
		const card = cards.get(id);
		if (card === undefined) up(id);
		else {
			up(card.group);
			if (card.depth !== undefined && card.module !== undefined)
				held.add(laneOf(card.module));
		}
	}
	return held;
}
