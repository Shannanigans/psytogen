import { useEffect, useState } from "react";
import type { Arrangement, ConnectorStyle } from "../frame.js";
import type { ChangesPlaced, MapPlaced, MapRouted } from "../map-answers.js";
import {
	failedAs,
	READING,
	type Reading,
	readAs,
	readOf,
	said,
} from "../reading.js";
import type { Where } from "./addresses.js";
import { lineOf, read, useEvents, type Watch } from "./served.js";

export type MapSource = "map" | "changes";

export type Drawn = {
	readonly where: Where;
	readonly source: MapSource;
	readonly placed: MapPlaced & Partial<Pick<ChangesPlaced, "changes">>;
	readonly routes: Reading<MapRouted>;
	readonly stale?: string;
};

/** The connectors' paths are read only once the cards are drawn, so no key waits on a route. */
export function useMapReads(
	where: Where,
	arrangement: Arrangement,
	style: ConnectorStyle,
	source: MapSource,
): { reads: Reading<Drawn>; watch: Watch } {
	const [reads, setReads] = useState<Reading<Drawn>>(READING);
	const { changes, watch } = useEvents();
	const [generation, setGeneration] = useState(0);
	const drawn = readOf(reads);
	const mapped = drawn?.placed.mapped;
	const laid = drawn?.placed.placement.arrangement;
	const from = drawn?.source;
	const at = drawn?.where;

	useEffect(() => {
		if (generation < 0 || changes < 0) return;
		let live = true;
		read<Drawn["placed"]>(where, [source, arrangement]).then(
			(placed) =>
				live &&
				setReads((was) => {
					const before = readOf(was);
					const same =
						before !== undefined &&
						before.where === where &&
						before.source === source &&
						readOf(before.routes) !== undefined &&
						before.placed.mapped === placed.mapped &&
						before.placed.placement.arrangement === arrangement;
					return readAs({
						where,
						source,
						placed,
						routes: same ? before.routes : READING,
					});
				}),
			(error) =>
				live &&
				setReads((was) => {
					const before = readOf(was);
					return before === undefined || before.where !== where
						? failedAs(lineOf(error))
						: readAs({ ...before, stale: lineOf(error) });
				}),
		);
		return () => {
			live = false;
		};
	}, [where, arrangement, generation, changes, source]);

	useEffect(() => {
		if (
			mapped === undefined ||
			laid === undefined ||
			from === undefined ||
			at === undefined
		)
			return;
		let live = true;
		setReads((was) => {
			const before = readOf(was);
			return before === undefined ||
				said(before.routes, {
					reading: () => true,
					failed: () => false,
					read: () => false,
				})
				? was
				: readAs({ ...before, routes: READING });
		});
		read<MapRouted>(at, [from, laid, style]).then(
			(routed) => {
				if (!live) return;
				if (routed.mapped !== mapped) setGeneration((g) => g + 1);
				else
					setReads((was) => {
						const before = readOf(was);
						return before !== undefined &&
							before.where === at &&
							before.source === from &&
							before.placed.mapped === routed.mapped &&
							before.placed.placement.arrangement === laid
							? readAs({ ...before, routes: readAs(routed) })
							: was;
					});
			},
			(error) =>
				live &&
				setReads((was) => {
					const before = readOf(was);
					return before === undefined
						? was
						: readAs({ ...before, routes: failedAs(lineOf(error)) });
				}),
		);
		return () => {
			live = false;
		};
	}, [at, laid, style, mapped, from]);

	return { reads, watch };
}
