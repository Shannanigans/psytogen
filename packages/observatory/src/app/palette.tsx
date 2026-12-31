import { useEffect, useMemo, useRef, useState } from "react";
import type { Act, Screen } from "../frame.js";
import type { MapPlaced } from "../map-answers.js";
import { readOf } from "../reading.js";
import type { EvalsRead } from "../reads.js";
import { type Where, whereOf } from "./addresses.js";
import type { Bound } from "./keys.js";
import { useLook } from "./look.js";
import {
	narrowed,
	PALETTE_ROWS,
	type PaletteGo,
	paletteRows,
} from "./palette-rows.js";
import { useEvalsTold, useEvents, useRead } from "./served.js";
import { drawsScreen } from "./source.js";

function Marked({ text, at }: { text: string; at: readonly number[] }) {
	const runs: { from: number; text: string; marked: boolean }[] = [];
	text.split("").forEach((c, i) => {
		const marked = at.includes(i);
		const last = runs.at(-1);
		if (last?.marked === marked) last.text += c;
		else runs.push({ from: i, text: c, marked });
	});
	return (
		<span>
			{runs.map((r) =>
				r.marked ? (
					<mark key={r.from}>{r.text}</mark>
				) : (
					<span key={r.from}>{r.text}</span>
				),
			)}
		</span>
	);
}

export function Palette({
	where,
	screen,
	cardsAlone,
	held,
	keys,
	offered,
	go,
	close,
}: {
	where: Where;
	screen: Screen;
	cardsAlone: boolean;
	held: MapPlaced | undefined;
	keys: readonly Bound[];
	offered: (act: Act) => boolean;
	go: (go: PaletteGo) => void;
	close: () => void;
}) {
	const look = useLook();
	const { changes } = useEvents();
	const told = useEvalsTold();
	const root = useMemo(() => whereOf(where.project), [where.project]);
	const map = readOf(
		useRead<MapPlaced>(
			where,
			changes,
			held === undefined ? ["map", look.settings.arrangement] : undefined,
		),
	);
	const evals = readOf(
		useRead<EvalsRead>(
			root,
			changes + told,
			cardsAlone || !drawsScreen("evals") ? undefined : ["evals"],
		),
	);
	const [query, setQuery] = useState("");
	const [moved, setMoved] = useState(0);
	const rows = useMemo(
		() =>
			paletteRows({
				screen,
				keys,
				offered,
				placed: held ?? map,
				evals: evals?.evals.map((e) => e.name),
				cardsAlone,
			}),
		[screen, keys, offered, held, map, evals, cardsAlone],
	);
	const { shown, matching } = narrowed(
		rows,
		query,
		!cardsAlone && drawsScreen("instance"),
	);
	const at = Math.min(moved, Math.max(0, shown.length - 1));
	const typed = query.trim() !== "";
	const list = useRef<HTMLDivElement>(null);
	useEffect(() => {
		list.current
			?.querySelector(".item.sel")
			?.scrollIntoView({ block: "nearest" });
	});
	return (
		<div className="scrim" onPointerDown={close}>
			<div
				className="canopy find palette"
				role="dialog"
				aria-label={cardsAlone ? "find a card" : "the palette"}
				onPointerDown={(e) => e.stopPropagation()}
			>
				<span className="prompt">›</span>
				<input
					value={query}
					placeholder={
						cardsAlone
							? "Find a card by name"
							: "Go to anything, or run a command"
					}
					aria-label={cardsAlone ? "a card's name" : "go to"}
					spellCheck={false}
					ref={(el) => el?.focus()}
					onChange={(e) => {
						setQuery(e.target.value);
						setMoved(0);
					}}
					onKeyDown={(e) => {
						if (e.key === "Escape") close();
						else if (e.key === "ArrowDown")
							setMoved(Math.min(at + 1, shown.length - 1));
						else if (e.key === "ArrowUp") setMoved(Math.max(at - 1, 0));
						else if (e.key === "Enter") {
							const row = shown[at];
							if (row !== undefined) go(row.row.go);
						} else return;
						e.preventDefault();
					}}
				/>
				<div className="list" role="listbox" ref={list}>
					{shown.length === 0 ? (
						<div className="item">
							<span className="kind">—</span>
							<span className="lowv">nothing matches</span>
						</div>
					) : (
						shown.map(({ row, at: marks }, i) => (
							<div key={`${row.group} ${row.kind} ${row.label}`}>
								{!typed && row.group !== shown[i - 1]?.row.group && (
									<div className="grp-label label">{row.group}</div>
								)}
								<button
									type="button"
									role="option"
									aria-selected={i === at}
									className={i === at ? "item sel" : "item"}
									onClick={() => go(row.go)}
								>
									<span className="kind">{row.kind}</span>
									<Marked text={row.label} at={marks} />
									<span className="hint">{row.hint}</span>
								</button>
							</div>
						))
					)}
				</div>
				<div className="foot">
					<span>
						<kbd>↑</kbd> <kbd>↓</kbd> move
					</span>
					<span>
						<kbd>⏎</kbd> run
					</span>
					<span>
						<kbd>esc</kbd> close
					</span>
					<span className="palette-count">
						{matching > PALETTE_ROWS ? `${PALETTE_ROWS}+` : matching} of{" "}
						{rows.length}
					</span>
				</div>
			</div>
		</div>
	);
}
