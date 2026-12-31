import { memo, useLayoutEffect, useRef, useState } from "react";
import type {
	ChangeMark,
	Changes,
	CoverageRead,
	MarkedLine,
} from "../changes.js";
import type { Lane, MapModel, Place } from "../kinds.js";
import type { Placement } from "../layout.js";
import { type Reading, readOf, said } from "../reading.js";
import { type Camera, panePoint, type View } from "./camera.js";
import { faces, keyOf } from "./keys.js";
import { keyed } from "./map-panel.js";
import { counted } from "./words.js";

const SIGN: Readonly<Record<ChangeMark, string>> = {
	added: "+",
	removed: "−",
	changed: "~",
};

const GROUPS: readonly (readonly [string, ChangeMark])[] = [
	["Added", "added"],
	["Removed", "removed"],
	["Changed", "changed"],
];

const drawn = (line: MarkedLine) =>
	line.card !== undefined || line.lane !== undefined;

const ratio = (n: number, of: number) => (of === 0 ? "—" : (n / of).toFixed(4));

const short = (commit: string) => commit.slice(0, 7);

function Head({ title, meta }: { title: string; meta: string }) {
	return (
		<div className="pane-head">
			<span className="title">{title}</span>
			<span className="meta">{meta}</span>
		</div>
	);
}

function Lines({
	title,
	mark,
	lines,
	choose,
}: {
	title: string;
	mark: ChangeMark;
	lines: readonly MarkedLine[];
	choose: (line: MarkedLine) => void;
}) {
	if (lines.length === 0) return null;
	return (
		<div className="sect">
			<div className="label">
				{title}
				<span className="cnt">{lines.length}</span>
			</div>
			{lines.map((line) => (
				<button
					type="button"
					key={line.text}
					className={drawn(line) ? "lnk change" : "lnk change off"}
					disabled={!drawn(line)}
					onClick={() => choose(line)}
				>
					<span className={`mk ${mark}`}>{SIGN[mark]}</span>
					<span>{line.text}</span>
				</button>
			))}
		</div>
	);
}

export const CheckPanel = memo(function CheckPanel({
	model,
	choose,
}: {
	model: Pick<MapModel, "deviations" | "lanes" | "groups">;
	choose: (at: Place) => void;
}) {
	const { deviations } = model;
	const drawn = deviations.filter((d) => d.at.kind !== "none").length;
	const titles = new Map([
		...model.lanes.map((l) => [l.id, `the lane ${l.title}`] as const),
		...model.groups.map((g) => [g.id, `the client ${g.title}`] as const),
	]);
	const where = (at: Place) =>
		at.kind === "none"
			? `not on the map: ${at.why}`
			: `on the map: ${titles.get(at.id) ?? at.id}`;
	return (
		<section className="pane map-changes map-check" aria-label="Check">
			<Head
				title="Check"
				meta={`${counted(deviations.length, "deviation")}, ${drawn} on the map`}
			/>
			<div className="pane-body">
				{deviations.length === 0 ? (
					<div className="note-line">
						check passes: it reports no deviation.
					</div>
				) : (
					<div className="sect">
						{keyed(deviations.map((d) => d.line)).map((key, i) => {
							const d = deviations[i];
							if (d === undefined) return null;
							return (
								<button
									type="button"
									key={key}
									className={
										d.at.kind === "none" ? "lnk change off" : "lnk change"
									}
									disabled={d.at.kind === "none"}
									onClick={() => choose(d.at)}
								>
									<span className="mk deviation">!</span>
									<span>
										{d.line}
										{d.at.kind !== "card" && (
											<span className="lowv"> · {where(d.at)}</span>
										)}
									</span>
								</button>
							);
						})}
					</div>
				)}
				<div className="note-line">
					what <span className="v">psytogen check</span> prints, in its order;
					one on the map chooses its place there
				</div>
			</div>
		</section>
	);
});

function Waiting({ title, line }: { title: string; line: string }) {
	return (
		<section className="pane map-changes" aria-label={title}>
			<Head title={title} meta="" />
			<div className="pane-body">
				<div className="note-line">{line}</div>
			</div>
		</section>
	);
}

export const ChangesPanel = memo(function ChangesPanel({
	changes,
	deviations,
	waiting,
	place,
	check,
}: {
	changes: Reading<Changes>;
	deviations: number;
	waiting: string;
	place: (at: Place) => void;
	check: () => void;
}) {
	const go = (line: MarkedLine) => {
		if (line.card !== undefined) place({ kind: "card", id: line.card });
		else if (line.lane !== undefined) place({ kind: "lane", id: line.lane });
	};
	return said(changes, {
		reading: () => <Waiting title="Changes" line={waiting} />,
		failed: (line) => <Waiting title="Changes" line={line} />,
		read: (c) => {
			const placed = c.lines.filter(drawn);
			return (
				<section className="pane map-changes" aria-label="Changes">
					<Head
						title="Changes"
						meta={`${c.head ?? "the working tree"} against ${c.name}`}
					/>
					<div className="pane-body">
						{GROUPS.map(([title, mark]) => (
							<Lines
								key={mark}
								title={title}
								mark={mark}
								lines={placed.filter((l) => l.mark === mark)}
								choose={go}
							/>
						))}
						{deviations > 0 && (
							<div className="sect">
								<div className="label">
									Would fail check
									<span className="cnt">{deviations}</span>
								</div>
								<button type="button" className="lnk change" onClick={check}>
									<span className="mk deviation">!</span>
									<span>
										the Check panel lists each, where the map draws it ·{" "}
										{faces(keyOf("check")).join(" ")}
									</span>
								</button>
							</div>
						)}
						{GROUPS.map(([title, mark]) => (
							<Lines
								key={`off ${mark}`}
								title={`${title}, not drawn on the map`}
								mark={mark}
								lines={c.lines.filter((l) => !drawn(l) && l.mark === mark)}
								choose={go}
							/>
						))}
						{c.lines.length === 0 && (
							<div className="note-line">
								The map is the same as {c.name}'s.
							</div>
						)}
						<div className="note-line">
							{c.newer ?? "the working tree"} against {c.name} at{" "}
							{short(c.commit)} · what{" "}
							<span className="v">
								psytogen diff {c.name} {c.newer ?? ":worktree"}
							</span>{" "}
							prints, drawn on the map
						</div>
					</div>
				</section>
			);
		},
	});
});

export const CoveragePanel = memo(function CoveragePanel({
	coverage,
	frameLane,
}: {
	coverage: Reading<CoverageRead>;
	frameLane: (lane: string) => void;
}) {
	return said(coverage, {
		reading: () => <Waiting title="Coverage" line="reading coverage…" />,
		failed: (line) => <Waiting title="Coverage" line={line} />,
		read: (c) => {
			const read = c.managed - c.optedOut;
			const added = c.optOuts.filter((o) => o.added).length;
			const against = readOf(c.against);
			const removed = against?.removed ?? [];
			const onMain = c.optOuts.length - added + removed.length;
			return (
				<section className="pane map-changes map-cov" aria-label="coverage">
					<Head
						title="Coverage"
						meta={
							against === undefined
								? "the working tree"
								: `${against.head ?? "the working tree"} against ${against.name} · ${short(against.commit)}`
						}
					/>
					<div className="pane-body">
						<div className="cov-figs">
							<div className="cov-fig">
								<span className="label">Covered, as check counts it</span>
								<span className="big">
									{c.managed}/{c.total}
								</span>
								<span className="lowv">{ratio(c.managed, c.total)}</span>
							</div>
							<div className="cov-fig">
								<span className="label">Opted-out files not counted</span>
								<span className="big">
									{read}/{c.total}
								</span>
								<span className="lowv">{ratio(read, c.total)}</span>
							</div>
							<div className={added > 0 ? "cov-fig warn" : "cov-fig"}>
								<span className="label">
									Opt-outs against {against?.name ?? "the main branch"}
								</span>
								<span className="big">
									{against === undefined
										? "—"
										: added > 0
											? `+${added}`
											: "none added"}
								</span>
								<span className="lowv">
									{said(c.against, {
										reading: () => "",
										failed: (line) => line,
										read: (a) =>
											`${c.optOuts.length} here · ${onMain} on ${a.name}`,
									})}
								</span>
							</div>
						</div>
						<div className="note-line">
							Over each module, and the Platform's parts together: its files as
							check counts them, then the same with its opted-out files not
							counted; <span className="am">⚑</span> marks a module holding
							opt-outs.
						</div>
						<div className="sect">
							<div className="label">
								Opt-outs, by file
								<span className="cnt">{c.optOuts.length + removed.length}</span>
							</div>
							{[
								...c.optOuts.filter((o) => o.added),
								...c.optOuts.filter((o) => !o.added),
							].map((o) => (
								<button
									type="button"
									key={o.file}
									className="lnk cov-opt"
									onClick={() => o.lane !== undefined && frameLane(o.lane)}
								>
									<span className={o.added ? "mk am" : "mk lowv"}>
										{o.added ? "+" : "·"}
									</span>
									<span className="cov-opt-body">
										<span className="cov-opt-top">
											<span className="v">{o.file}</span>
											<span className={o.added ? "am" : "lowv"}>
												{o.added
													? "added"
													: against === undefined
														? ""
														: `on ${against.name}`}
											</span>
										</span>
										<span className="dimv">{o.why}</span>
										{o.excuses.length > 0 && (
											<span className="cov-opt-excuses">
												{o.excuses.map((l) => (
													<span
														key={`${l.form} ${l.text}`}
														className="cov-opt-line"
													>
														<span className="lowv">{l.form}</span>
														<span className="v">{l.text}</span>
													</span>
												))}
											</span>
										)}
										<span className="lowv">{o.hash.slice(0, 8)}</span>
									</span>
								</button>
							))}
							{removed.map((o) => (
								<button
									type="button"
									key={`gone ${o.file}`}
									className="lnk cov-opt"
									onClick={() => o.lane !== undefined && frameLane(o.lane)}
								>
									<span className="mk removed">−</span>
									<span className="cov-opt-body">
										<span className="cov-opt-top">
											<span className="v">{o.file}</span>
											<span className="lowv">removed</span>
										</span>
										<span className="dimv">{o.why}</span>
									</span>
								</button>
							))}
						</div>
						<div className="note-line">
							An opt-out names one file in{" "}
							<span className="v">settings.optOuts</span> and says why. It
							excuses that file's lines outside the form, each listed under it
							as <span className="v">check</span> found it, and nothing else; a
							change to the file's text changes its hash, which{" "}
							<span className="v">diff</span> shows. Click one to frame its
							module.
						</div>
					</div>
				</section>
			);
		},
	});
});

const TAG_GAP = 3;

const RING_GAP = 24;

type Pair = readonly [number, number];

export type Tag = {
	readonly id: string;
	readonly at: Pair;
	readonly size: Pair;
	readonly away: Pair;
};

export function apart(tags: readonly Tag[], gap: number): Map<string, Pair> {
	const placed: { x: number; y: number; w: number; h: number }[] = [];
	const out = new Map<string, Pair>();
	for (const { id, at, size, away } of tags) {
		const [w, h] = size;
		const step = h + gap;
		let [x, y] = at;
		for (
			let k = 1;
			placed.some(
				(p) => x < p.x + p.w && p.x < x + w && y < p.y + p.h && p.y < y + h,
			);
			k++
		) {
			x = at[0] + away[0] * step * k;
			y = at[1] + away[1] * step * k;
		}
		placed.push({ x, y, w, h });
		out.set(id, [x, y]);
	}
	return out;
}

type Placed = {
	readonly lane: Lane;
	readonly files: { readonly managed: number; readonly optedOut: number };
	readonly at: Pair;
	readonly away: Pair;
	readonly width?: number;
};

export function CoverageTags({
	model,
	placement,
	camera,
	view,
	frameLane,
}: {
	model: MapModel;
	placement: Placement;
	camera: Camera;
	view: View;
	frameLane: (lane: string) => void;
}) {
	const held = useRef<HTMLDivElement>(null);
	const [sizes, setSizes] = useState<ReadonlyMap<string, Pair>>(new Map());
	useLayoutEffect(() => {
		const tags = held.current?.querySelectorAll<HTMLElement>(".cov-tag") ?? [];
		const next = new Map<string, Pair>();
		for (const t of tags)
			next.set(t.dataset.lane ?? "", [t.offsetWidth, t.offsetHeight]);
		setSizes((was) =>
			[...next].every(([id, [w, h]]) => {
				const old = was.get(id);
				return old?.[0] === w && old[1] === h;
			}) && was.size === next.size
				? was
				: next,
		);
	});
	const tags = model.lanes.flatMap((lane): Placed[] => {
		if (
			(lane.kind !== "module" && lane.kind !== "platform") ||
			lane.files === undefined
		)
			return [];
		const files = lane.files;
		if (placement.arrangement === "bands") {
			const l = placement.lanes.find((x) => x.id === lane.id);
			if (l === undefined) return [];
			const [x, y] = panePoint(camera, view, [l.x + 2, placement.fence.y]);
			return [
				{
					lane,
					files,
					at: [x, y + TAG_GAP],
					away: [0, 1],
					width: Math.max(86, Math.min(220, (l.w + 4) * camera.k)),
				},
			];
		}
		const l = placement.lanes.find((x) => x.id === lane.id);
		if (l === undefined) return [];
		const mid = (l.a0 + l.a1) / 2;
		const r = placement.fence.r + RING_GAP;
		return [
			{
				lane,
				files,
				at: panePoint(camera, view, [Math.cos(mid) * r, Math.sin(mid) * r]),
				away: [Math.cos(mid), Math.sin(mid)],
			},
		];
	});
	const moved = apart(
		tags.map((t) => ({
			id: t.lane.id,
			at: t.at,
			away: t.away,
			size: sizes.get(t.lane.id) ?? [0, 0],
		})),
		TAG_GAP,
	);
	return (
		<div className="cov-tags" ref={held}>
			{tags.map(({ lane, files, at, width }) => {
				const { managed, optedOut } = files;
				const [x, y] = moved.get(lane.id) ?? at;
				const transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
				return (
					<button
						type="button"
						key={lane.id}
						data-lane={lane.id}
						className={`cov-tag${optedOut > 0 ? " has-opt" : ""}${placement.arrangement === "rings" ? " ring" : ""}`}
						style={{ transform, width }}
						title={`${lane.title} · ${faces(keyOf("coverage")).join(" ")}`}
						onClick={() => frameLane(lane.id)}
					>
						<span className="ct-head">
							<span className="ct-name">{lane.title}</span>
							{optedOut > 0 && <span className="ct-opt">⚑ {optedOut}</span>}
						</span>
						<span className="ct-fig">
							<b>
								{managed}/{managed}
							</b>
							<span className="lowv"> · </span>
							<span className={optedOut > 0 ? "am" : ""}>
								{managed - optedOut}/{managed}
							</span>
						</span>
						<span className="ct-bar">
							<i style={{ flexGrow: managed - optedOut }} />
							{optedOut > 0 && (
								<i className="opt" style={{ flexGrow: optedOut }} />
							)}
						</span>
					</button>
				);
			})}
		</div>
	);
}
