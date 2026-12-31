import type { Changes } from "./changes.js";
import {
	ARRANGEMENTS,
	type Arrangement,
	CONNECTORS,
	type ConnectorStyle,
} from "./frame.js";
import type { MapModel } from "./kinds.js";
import { type Placement, placeMap } from "./layout.js";
import {
	LAYOUT_PROBLEMS,
	type LayoutProblem,
	layoutProblems,
} from "./layout-problems.js";
import type { Answered } from "./reading.js";
import { connectorPath, type MapLayout, type Path, routeMap } from "./route.js";

export type MapPlaced = {
	readonly mapped: number;
	readonly model: MapModel;
	readonly placement: Placement;
};

export type ChangesPlaced = MapPlaced & { readonly changes: Answered<Changes> };

export type Found = {
	readonly problem: LayoutProblem;
	readonly says: string;
	readonly named: readonly string[];
};

export type MapRouted = {
	readonly mapped: number;
	readonly paths: readonly { readonly id: string; readonly path: Path }[];
	readonly connectors: number;
	readonly found: readonly Found[];
};

export type MapAnswers = {
	placed(arrangement: Arrangement): MapPlaced;
	routed(arrangement: Arrangement, style: ConnectorStyle): MapRouted;
};

export const isArrangement = (text: string | undefined): text is Arrangement =>
	ARRANGEMENTS.some((a) => a === text);

export const isConnectorStyle = (
	text: string | undefined,
): text is ConnectorStyle => CONNECTORS.styles.some((s) => s.style === text);

export function mapAnswers(model: MapModel, mapped: number): MapAnswers {
	const placements = new Map<Arrangement, Placement>();
	const layouts = new Map<Arrangement, MapLayout>();
	const routes = new Map<string, MapRouted>();
	const placementOf = (arrangement: Arrangement): Placement => {
		const kept = placements.get(arrangement);
		if (kept !== undefined) return kept;
		const placed = placeMap(model, arrangement);
		placements.set(arrangement, placed);
		return placed;
	};
	const layoutOf = (arrangement: Arrangement): MapLayout => {
		const kept = layouts.get(arrangement);
		if (kept !== undefined) return kept;
		const laid = routeMap(model, placementOf(arrangement));
		layouts.set(arrangement, laid);
		return laid;
	};
	return {
		placed: (arrangement) => ({
			mapped,
			model,
			placement: placementOf(arrangement),
		}),
		routed: (arrangement, style) => {
			const key = `${arrangement} ${style}`;
			const kept = routes.get(key);
			if (kept !== undefined) return kept;
			const layout = layoutOf(arrangement);
			const problems = layoutProblems(model, layout, style);
			const answer: MapRouted = {
				mapped,
				paths: layout.routes.map((r) => ({
					id: r.id,
					path: connectorPath(r, style),
				})),
				connectors: problems.connectors,
				found: (Object.keys(LAYOUT_PROBLEMS) as LayoutProblem[]).flatMap(
					(problem) => {
						const named = problems.found[problem];
						return named.length === 0
							? []
							: [{ problem, says: LAYOUT_PROBLEMS[problem], named }];
					},
				),
			};
			routes.set(key, answer);
			return answer;
		},
	};
}
