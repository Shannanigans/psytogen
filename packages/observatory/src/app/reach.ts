import type { MapModel } from "../kinds.js";
import type { Box, Placed } from "../layout.js";

const centre = (b: Box): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];

export function nearest(
	cards: readonly Placed[],
	from: { readonly id?: string; readonly at: readonly [number, number] },
	[dx, dy]: readonly [number, number],
): string | undefined {
	let best: { id: string; score: number } | undefined;
	for (const c of cards) {
		if (c.id === from.id) continue;
		const [x, y] = centre(c.box);
		const ax = (x - from.at[0]) * dx + (y - from.at[1]) * dy;
		if (from.id !== undefined && ax <= 4) continue;
		const across =
			Math.abs((x - from.at[0]) * dy) + Math.abs((y - from.at[1]) * dx);
		const score =
			from.id !== undefined
				? ax + across * 2.5
				: Math.hypot(x - from.at[0], y - from.at[1]);
		if (best === undefined || score < best.score) best = { id: c.id, score };
	}
	return best?.id;
}

export function neighbours(
	model: MapModel,
	cards: readonly Placed[],
	id: string,
): string[] {
	const at = new Map(cards.map((c) => [c.id, c.box]));
	const ids = new Set<string>();
	for (const c of model.connectors) {
		if (c.from === id) ids.add(c.to);
		if (c.to === id) ids.add(c.from);
	}
	return [...ids]
		.filter((n) => at.has(n))
		.sort((a, b) => {
			const p = at.get(a) as Box;
			const q = at.get(b) as Box;
			return p.y - q.y || p.x - q.x;
		});
}
