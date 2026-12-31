import type { CheckOutput, Manifest } from "@psytogen/mapper";
import {
	type CardKind,
	type ConnectorKind,
	descriptionOf,
	type MapModel,
	partName,
} from "./kinds.js";
import { litBy } from "./lit.js";
import { mapModel, type Part } from "./map.js";

export type Drawn = {
	readonly kind: CardKind;
	readonly name: string;
	readonly purpose?: string;
};

export type Slice = {
	readonly around: string;
	readonly parts: Readonly<Record<string, Part | Drawn>>;
	readonly connectors: readonly {
		readonly kind: ConnectorKind;
		readonly from: string;
		readonly to: string;
		readonly held?: "column";
	}[];
	readonly files: readonly string[];
};

export type Around =
	| { readonly slice: Slice; readonly model: MapModel }
	| { readonly nearest: readonly string[] }
	| { readonly several: readonly string[] };

const NEAREST = 3;

const INSIDE = new Set(["steps", "values", "types", "exports"]);

const distance = (a: string, b: string): number => {
	let above = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++)
			row[j] = Math.min(
				(above[j] as number) + 1,
				(row[j - 1] as number) + 1,
				(above[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
			);
		above = row;
	}
	return above[b.length] as number;
};

export function around(
	manifest: Manifest,
	name: string,
	check?: Pick<CheckOutput, "coverage">,
): Around {
	const records = new Map<string, Part>();
	const model = mapModel(manifest, check, records);
	const named = model.cards.filter(
		(c) => c.id === name || partName(c) === name,
	);
	if (named.length > 1) return { several: named.map((c) => c.id).sort() };
	const card = named[0];
	if (card === undefined) {
		const typed = name.toLowerCase();
		const names = [...new Set(model.cards.map(partName))];
		const by = new Map(names.map((n) => [n, distance(typed, n.toLowerCase())]));
		return {
			nearest: names
				.sort(
					(a, b) =>
						(by.get(a) as number) - (by.get(b) as number) || (a < b ? -1 : 1),
				)
				.slice(0, NEAREST),
		};
	}
	const lit = litBy(model, card.id);
	const parts: Record<string, Part | Drawn> = {};
	for (const c of model.cards) {
		if (c.id !== card.id && !lit.cards.has(c.id)) continue;
		const record = records.get(c.id);
		const purpose =
			c.kind === "provider" || c.kind === "wiring"
				? descriptionOf(c)
				: undefined;
		parts[c.id] =
			record === undefined
				? {
						kind: c.kind,
						name: c.name,
						...(purpose === undefined ? {} : { purpose }),
					}
				: c.id === card.id
					? record
					: (Object.fromEntries(
							Object.entries(record).filter(([key]) => !INSIDE.has(key)),
						) as Part);
	}
	const files = new Set<string>();
	for (const part of Object.values(parts))
		if ("file" in part && typeof part.file === "string") files.add(part.file);
	return {
		model,
		slice: {
			around: card.id,
			parts,
			connectors: model.connectors
				.filter((c) => lit.connectors.has(c.id))
				.map(({ kind, from, to, held }) => ({
					kind,
					from,
					to,
					...(held === undefined ? {} : { held }),
				})),
			files: [...files].sort(),
		},
	};
}
