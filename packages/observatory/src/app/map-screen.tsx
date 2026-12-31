import { markedText } from "@psytogen/mapper/text";
import {
	type PointerEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useLocation, useNavigate } from "react-router";
import type { Changes, CoverageRead } from "../changes.js";
import {
	type ActOn,
	ARRANGEMENTS,
	type Arrangement,
	type Overlay,
} from "../frame.js";
import { laneId, type Place, partName, SELECTABLE_GROUPS } from "../kinds.js";
import type { Box } from "../layout.js";
import { drawnOnSelection, litBy, NOTHING_LIT } from "../lit.js";
import {
	type Answered,
	inner,
	READING,
	type Reading,
	readOf,
	said,
} from "../reading.js";
import { flowAddress } from "./addresses.js";
import {
	around,
	between,
	type Camera,
	clearOf,
	FAR,
	fit,
	framed,
	framedLegibly,
	openingOf,
	panePoint,
	panned,
	resized,
	STEP,
	TOOLS,
	transformOf,
	within,
	zoomed,
} from "./camera.js";
import { useActs, useHeldMap, usePalette } from "./frame.js";
import { faces, keyOf } from "./keys.js";
import { useLook } from "./look.js";
import { MapDrawing } from "./map-drawing.js";
import {
	ChangesPanel,
	CheckPanel,
	CoveragePanel,
	CoverageTags,
} from "./map-overlays.js";
import { MapPanel, moduleLanes, Overview } from "./map-panel.js";
import { useMapReads } from "./map-reads.js";
import { NONE, useMapView } from "./map-view.js";
import { useOpenFile } from "./open-file.js";
import { nearest, neighbours } from "./reach.js";
import { unwatchedLine, useRead, useWhere } from "./served.js";
import { drawsAct } from "./source.js";
import { useToast } from "./toast.js";
import {
	counted,
	type Measure,
	TEXT_CLASSES,
	type TextClass,
} from "./words.js";

type Mode =
	| { readonly kind: "browse" }
	| { readonly kind: "jump"; readonly typed: string };

const BROWSE: Mode = { kind: "browse" };

const JUMP_LETTERS = "asdfghjklqwertyuiopzxcvbnm";

const DIRECTIONS: Readonly<Record<string, readonly [number, number]>> = {
	arrowup: [0, -1],
	arrowdown: [0, 1],
	arrowleft: [-1, 0],
	arrowright: [1, 0],
};

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const timeOf = (property: string, otherwise: number): number => {
	const value = getComputedStyle(document.documentElement)
		.getPropertyValue(property)
		.trim();
	const n = Number.parseFloat(value);
	if (!Number.isFinite(n)) return otherwise;
	return value.endsWith("ms") ? n : n * 1000;
};

const centreOf = (b: Box): [number, number] => [b.x + b.w / 2, b.y + b.h / 2];

function useMeasure(painted: number): Measure | undefined {
	const [measure, setMeasure] = useState<Measure | undefined>(undefined);
	useLayoutEffect(() => {
		if (painted === 0) return;
		const ns = "http://www.w3.org/2000/svg";
		const probe = document.createElementNS(ns, "svg");
		probe.setAttribute("class", "measure-probe");
		document.body.append(probe);
		const fonts = new Map<
			TextClass,
			{ font: string; upper: boolean; spacing: number }
		>();
		for (const cls of TEXT_CLASSES) {
			const t = document.createElementNS(ns, "text");
			t.setAttribute("class", cls);
			t.textContent = "x";
			probe.append(t);
			const cs = getComputedStyle(t);
			fonts.set(cls, {
				font: `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
				upper: cs.textTransform === "uppercase",
				spacing: Number.parseFloat(cs.letterSpacing) || 0,
			});
		}
		probe.remove();
		const context = document.createElement("canvas").getContext("2d");
		if (context === null) return;
		const widths = new Map<string, number>();
		setMeasure(() => (cls: TextClass, text: string) => {
			const key = `${cls} ${text}`;
			const kept = widths.get(key);
			if (kept !== undefined) return kept;
			const f = fonts.get(cls);
			if (f === undefined) return 0;
			context.font = f.font;
			const marked = markedText(text);
			const width =
				context.measureText(f.upper ? marked.toUpperCase() : marked).width +
				f.spacing * marked.length;
			widths.set(key, width);
			return width;
		});
	}, [painted]);
	return measure;
}

export function MapTools({
	arrangement,
	zoom,
	walking,
	overlay,
	changes,
	optedOut,
	deviations,
	act,
}: {
	arrangement: Arrangement;
	zoom: number;
	walking: string | undefined;
	overlay: Overlay | undefined;
	changes: number | undefined;
	optedOut: number | undefined;
	deviations: number;
	act: (
		what:
			| "zoom-in"
			| "zoom-out"
			| "whole"
			| { arrangement: Arrangement }
			| { overlay: Overlay },
	) => void;
}) {
	const named = (what: "zoom-in" | "zoom-out" | "whole") =>
		faces(keyOf(what)).join(" ");
	return (
		<div className="map-tools">
			<kbd>{faces(keyOf("arrangement")).join(" ")}</kbd>
			<span className="seg-btns" data-key={keyOf("arrangement")}>
				{ARRANGEMENTS.map((a) => (
					<button
						type="button"
						key={a}
						aria-pressed={a === arrangement}
						title={`${a} · ${faces(keyOf("arrangement")).join(" ")}`}
						onClick={() => act({ arrangement: a })}
					>
						{a === "bands" ? "Bands" : "Rings"}
					</button>
				))}
			</span>
			{drawsAct("changes") && (
				<button
					type="button"
					className="chip overlay"
					data-key={keyOf("changes")}
					aria-pressed={overlay === "changes"}
					title={`the changes against the main branch · ${faces(keyOf("changes")).join(" ")}`}
					onClick={() => act({ overlay: "changes" })}
				>
					<kbd>{faces(keyOf("changes")).join(" ")}</kbd>
					<span className="label">Changes</span>
					{changes !== undefined && <span className="lowv">{changes}</span>}
				</button>
			)}
			<button
				type="button"
				className="chip overlay"
				data-key={keyOf("coverage")}
				aria-pressed={overlay === "coverage"}
				title={`the coverage overlay · ${faces(keyOf("coverage")).join(" ")}`}
				onClick={() => act({ overlay: "coverage" })}
			>
				<kbd>{faces(keyOf("coverage")).join(" ")}</kbd>
				<span className="label">Coverage</span>
				{optedOut !== undefined && optedOut > 0 && (
					<span className="am">⚑ {optedOut}</span>
				)}
			</button>
			{deviations > 0 && (
				<button
					type="button"
					className="chip overlay"
					data-key={keyOf("check")}
					aria-pressed={overlay === "check"}
					title={`what check reports, each deviation · ${faces(keyOf("check")).join(" ")}`}
					onClick={() => act({ overlay: "check" })}
				>
					<kbd>{faces(keyOf("check")).join(" ")}</kbd>
					<span className="label">Check</span>
					<span className="deviates">{deviations}</span>
				</button>
			)}
			<span className="seg-btns zoom-btns">
				<button
					type="button"
					data-key={keyOf("zoom-out")}
					title={`zoom out · ${named("zoom-out")}`}
					onClick={() => act("zoom-out")}
				>
					−
				</button>
				<span className="zoomro">{Math.round(zoom * 100)}%</span>
				<button
					type="button"
					data-key={keyOf("zoom-in")}
					title={`zoom in · ${named("zoom-in")}`}
					onClick={() => act("zoom-in")}
				>
					+
				</button>
				<button
					type="button"
					className="whole"
					data-key={keyOf("whole")}
					title={`the whole map · ${named("whole")}`}
					onClick={() => act("whole")}
				>
					<kbd>{named("whole")}</kbd>Fit
				</button>
			</span>
			{walking !== undefined && <span className="chip walk">{walking}</span>}
		</div>
	);
}

type Target = {
	readonly id: string;
	readonly label: string;
	readonly x: number;
	readonly y: number;
};

export function MapScreen() {
	const where = useWhere();
	const look = useLook();
	const navigate = useNavigate();
	const arrangement = look.settings.arrangement;
	const style = look.settings.connectors;
	const {
		view,
		setView,
		camera,
		setCamera,
		selection,
		setSelection,
		overlay,
		setOverlay,
		setMapped,
		setDeviations,
		layOut,
	} = useMapView();
	const { reads, watch } = useMapReads(
		where,
		arrangement,
		style,
		overlay === "changes" ? "changes" : "map",
	);
	const measure = useMeasure(look.painted);
	const pane = useRef<HTMLElement>(null);
	const [mode, setMode] = useState<Mode>(BROWSE);
	const { toast, say } = useToast();
	const palette = usePalette();
	const openFile = useOpenFile(where, say);
	const [gliding, setGliding] = useState(false);
	const shown = useRef<Camera | undefined>(undefined);
	shown.current = camera;
	const motion = useRef(0);
	const aim = useRef<Camera | undefined>(undefined);
	const opened = useRef<Camera | undefined>(undefined);
	const halt = useCallback(() => {
		cancelAnimationFrame(motion.current);
		aim.current = undefined;
	}, []);
	const drag = useRef<
		| { x: number; y: number; from: Camera; card?: string; moved: boolean }
		| undefined
	>(undefined);

	const read = readOf(reads);
	const drawn = read?.placed;
	const changes: Reading<Changes> =
		read?.source === "changes" ? (drawn?.changes ?? READING) : READING;
	const marked = readOf(changes);
	const changeCount = readOf(
		inner(
			useRead<Answered<Changes>>(
				where,
				drawn?.mapped ?? -1,
				drawsAct("changes") ? ["changes"] : undefined,
			),
		),
	)?.lines.length;
	const coverage = useRead<CoverageRead>(
		where,
		drawn?.mapped ?? 0,
		overlay === "coverage" ? ["coverage"] : undefined,
	);
	const toggle = useCallback(
		(o: Overlay) => setOverlay((was) => (was === o ? undefined : o)),
		[setOverlay],
	);
	const unwatched = unwatchedLine(watch);
	const mapping = drawn?.mapped;
	useEffect(() => {
		if (mapping !== undefined) setMapped(mapping);
	}, [mapping, setMapped]);
	const cleared = useCallback(() => {
		const panel = pane.current?.querySelector<HTMLElement>(".map-changes");
		return panel === null || panel === undefined
			? 0
			: panel.offsetLeft + panel.offsetWidth;
	}, []);
	const model = drawn?.model;
	useEffect(() => {
		if (model !== undefined) setDeviations(model.deviations);
	}, [model, setDeviations]);
	const placement = drawn?.placement;
	const bounds = placement?.bounds;
	const boxes = useMemo(
		() =>
			new Map(
				[...(placement?.cards ?? []), ...(placement?.groups ?? [])].map((c) => [
					c.id,
					c.box,
				]),
			),
		[placement],
	);
	const lit = useMemo(
		() =>
			model === undefined || selection.id === undefined
				? NOTHING_LIT
				: litBy(model, selection.id),
		[model, selection.id],
	);

	useLayoutEffect(() => {
		const el = pane.current;
		if (el === null) return;
		const size = () => setView({ w: el.clientWidth, h: el.clientHeight });
		size();
		const watcher = new ResizeObserver(size);
		watcher.observe(el);
		return () => watcher.disconnect();
	}, [setView]);

	const moveTo = useCallback(
		(to: Camera, now = false) => {
			halt();
			const from = shown.current;
			if (now || from === undefined || reduced()) {
				setCamera(to);
				return;
			}
			aim.current = to;
			const ms = timeOf("--t-glide", 650);
			const start = performance.now();
			const step = (t: number) => {
				const u = Math.min(1, (t - start) / ms);
				setCamera(between(from, to, 1 - (1 - u) ** 3));
				if (u < 1) motion.current = requestAnimationFrame(step);
				else aim.current = undefined;
			};
			motion.current = requestAnimationFrame(step);
		},
		[setCamera, halt],
	);

	const latest = useRef({
		view,
		selected: selection.id,
		stores: model?.stores,
	});
	latest.current = { view, selected: selection.id, stores: model?.stores };
	useEffect(() => {
		if (placement === undefined) return;
		const { view, selected, stores } = latest.current;
		const was = layOut(placement.arrangement);
		const placed = new Map(placement.cards.map((c) => [c.id, c.box]));
		const held = new Set([
			...placed.keys(),
			...placement.groups.map((g) => g.id),
			...(stores ?? []).map((s) => s.id),
		]);
		setSelection((s) =>
			s.id === undefined || held.has(s.id)
				? s.anchor === undefined || held.has(s.anchor)
					? s
					: { ...s, anchor: s.id, walk: -1 }
				: NONE,
		);
		if (was === undefined) {
			opened.current = openingOf(placement, view);
			setCamera(opened.current);
			return;
		}
		if (was === placement.arrangement) {
			setCamera((c) => c && within(c, placement.bounds, view));
			return;
		}
		const at = selected === undefined ? undefined : placed.get(selected);
		const k = shown.current?.k ?? 1;
		moveTo(
			clearOf(view, cleared(), (clear) =>
				at === undefined
					? openingOf(placement, clear)
					: { x: centreOf(at)[0], y: centreOf(at)[1], k },
			),
		);
		if (reduced()) return;
		setGliding(true);
		const done = window.setTimeout(
			() => setGliding(false),
			timeOf("--t-glide", 650),
		);
		return () => window.clearTimeout(done);
	}, [placement, moveTo, setSelection, setCamera, layOut, cleared]);

	const seen = useRef(view);
	useEffect(() => {
		const was = seen.current;
		seen.current = view;
		if (placement === undefined || (was.w === view.w && was.h === view.h))
			return;
		const first = opened.current;
		const again = openingOf(placement, view);
		opened.current = again;
		setCamera((c) =>
			c === undefined
				? c
				: c === first
					? again
					: resized(c, placement.bounds, was, view),
		);
	}, [view, placement, setCamera]);

	useEffect(() => {
		const el = pane.current;
		if (el === null || bounds === undefined) return;
		const wheel = (e: WheelEvent) => {
			if (e.target instanceof Element && e.target.closest(".map-tools")) return;
			e.preventDefault();
			halt();
			const unit = e.deltaMode === 1 ? 16 : 1;
			const r = el.getBoundingClientRect();
			setCamera((c) => {
				if (c === undefined) return c;
				if (e.ctrlKey || e.metaKey)
					return zoomed(
						c,
						Math.exp(-e.deltaY * unit * 0.0025),
						[e.clientX - r.left, e.clientY - r.top],
						bounds,
						view,
					);
				if (e.shiftKey)
					return within(
						{ ...c, x: c.x + ((e.deltaX || e.deltaY) * unit) / c.k },
						bounds,
						view,
					);
				return within(
					{
						...c,
						x: c.x + (e.deltaX * unit) / c.k,
						y: c.y + (e.deltaY * unit) / c.k,
					},
					bounds,
					view,
				);
			});
		};
		el.addEventListener("wheel", wheel, { passive: false });
		return () => el.removeEventListener("wheel", wheel);
	}, [bounds, view, setCamera, halt]);

	const inView = (b: Box) => {
		if (camera === undefined) return false;
		const [x, y] = panePoint(camera, view, centreOf(b));
		return x > cleared() + 40 && x < view.w - 40 && y > 60 && y < view.h - 30;
	};

	const frameAround = (ids: readonly string[], most: number) => {
		const box = around(
			ids.flatMap((id) => {
				const b = boxes.get(id);
				return b === undefined ? [] : [b];
			}),
		);
		if (box !== undefined)
			moveTo(clearOf(view, cleared(), (clear) => framed(box, clear, { most })));
	};

	const frameTables = (ids: readonly string[]) => {
		const tables = ids.flatMap((id) => {
			const b = boxes.get(id);
			return b === undefined ? [] : [b];
		});
		const box = around(tables);
		if (box === undefined) return;
		moveTo(
			clearOf(view, cleared(), (clear) =>
				framedLegibly(box, clear, tables, 1.3),
			),
		);
	};

	const select = (id: string | undefined, { frame = false } = {}) => {
		setSelection({ id, anchor: id, walk: -1 });
		const store = model?.stores.find((s) => s.id === id);
		if (store !== undefined) return frameTables(store.tables);
		const b = id === undefined ? undefined : boxes.get(id);
		if (b !== undefined && camera !== undefined && (frame || !inView(b))) {
			const [x, y] = centreOf(b);
			moveTo(
				clearOf(view, cleared(), () => ({ x, y, k: Math.max(camera.k, 0.85) })),
			);
		}
	};

	const whole = () =>
		bounds !== undefined &&
		moveTo(clearOf(view, cleared(), (clear) => fit(bounds, clear, 16, TOOLS)));
	const refit = useRef(whole);
	refit.current = whole;
	const paneled = useRef(overlay);
	useEffect(() => {
		if (paneled.current === overlay) return;
		paneled.current = overlay;
		refit.current();
	}, [overlay]);

	const frameLane = (id: string) => {
		if (placement === undefined || model === undefined) return;
		const lane = placement.lanes.find((l) => l.id === id);
		const box =
			placement.arrangement === "bands" && lane !== undefined && "x" in lane
				? {
						x: lane.x - 10,
						y: placement.fence.y,
						w: lane.w + 20,
						h: placement.fence.h,
					}
				: around(
						model.cards.flatMap((c) => {
							const b = boxes.get(c.id);
							return c.module !== undefined &&
								laneId(c.module) === id &&
								c.depth !== undefined &&
								b !== undefined
								? [b]
								: [];
						}),
					);
		if (box !== undefined)
			moveTo(
				clearOf(view, cleared(), (clear) => framed(box, clear, { most: 1.1 })),
			);
	};

	const place = (at: Place) => {
		if (at.kind === "card") select(at.id, { frame: true });
		else if (at.kind === "lane") frameLane(at.id);
		else if (at.kind === "group") {
			const box = boxes.get(at.id);
			if (box !== undefined)
				moveTo(
					clearOf(view, cleared(), (clear) =>
						framed(box, clear, { most: 1.1 }),
					),
				);
		}
	};
	const placing = useRef(place);
	useLayoutEffect(() => {
		placing.current = place;
	});
	const choosePlace = useCallback((at: Place) => placing.current(at), []);
	const location = useLocation();
	const arriving = (location.state as { card?: string } | null)?.card;
	const framing = camera !== undefined && placement !== undefined;
	useEffect(() => {
		if (arriving === undefined || !framing) return;
		choosePlace({ kind: "card", id: arriving });
		navigate(
			{ pathname: location.pathname, search: location.search },
			{ replace: true, state: null },
		);
	}, [arriving, framing, choosePlace, navigate, location]);
	useHeldMap(drawn);
	const openSelected = () => {
		const card = model?.cards.find((c) => c.id === selection.id);
		const file = card?.facts.find((f) => f.name === "file")?.value;
		if (card === undefined) return say("select a card first");
		if (file === undefined) return say(`${partName(card)} names no file`);
		openFile(file);
	};
	const chooseLane = useCallback(
		(id: string) => placing.current({ kind: "lane", id }),
		[],
	);
	const toggleCheck = useCallback(() => toggle("check"), [toggle]);

	const zoomBy = (factor: number) => {
		const from = aim.current ?? camera;
		if (from !== undefined && bounds !== undefined)
			moveTo(zoomed(from, factor, [view.w / 2, view.h / 2], bounds, view));
	};

	const tool = (
		what:
			| "zoom-in"
			| "zoom-out"
			| "whole"
			| { arrangement: Arrangement }
			| { overlay: Overlay },
	) => {
		if (what === "zoom-in") zoomBy(STEP);
		else if (what === "zoom-out") zoomBy(1 / STEP);
		else if (what === "whole") whole();
		else if ("overlay" in what) toggle(what.overlay);
		else look.set("arrangement", what.arrangement);
	};

	const name = (id: string | undefined) => {
		const card = model?.cards.find((c) => c.id === id);
		const group = model?.groups.find(
			(g) => g.id === id && SELECTABLE_GROUPS.has(g.kind),
		);
		const store = model?.stores.find((s) => s.id === id);
		return card !== undefined
			? partName(card)
			: (group?.title ?? store?.name ?? "");
	};

	const acts: Record<ActOn<"map">, (press: string) => void> = {
		move: (press) => {
			if (placement === undefined || camera === undefined) return;
			const dir = DIRECTIONS[press];
			const id = selection.id;
			const at = id === undefined ? undefined : boxes.get(id);
			if (dir === undefined) return;
			const next = nearest(
				placement.cards,
				id === undefined || at === undefined
					? { at: [camera.x, camera.y] }
					: { id, at: centreOf(at) },
				dir,
			);
			if (next !== undefined) select(next);
		},
		walk: (press) => {
			if (model === undefined || placement === undefined) return;
			const anchor = selection.anchor;
			if (anchor === undefined) return;
			const list = neighbours(model, placement.cards, anchor);
			if (list.length === 0) return say("nothing is connected to it");
			const d = press === "[" ? -1 : 1;
			const walk =
				(((selection.walk + d) % list.length) + list.length) % list.length;
			const id = list[walk];
			setSelection({ id, anchor, walk });
			const b = id === undefined ? undefined : boxes.get(id);
			if (b !== undefined && camera !== undefined && !inView(b))
				moveTo({ x: centreOf(b)[0], y: centreOf(b)[1], k: camera.k });
		},
		back: () =>
			selection.anchor !== undefined && selection.id !== selection.anchor
				? select(selection.anchor)
				: select(undefined),
		find: () => palette(true),
		jump: () => setMode({ kind: "jump", typed: "" }),
		tables: () => {
			const stores = model?.stores ?? [];
			if (stores.length === 0) return say("the map holds no store");
			const at = stores.findIndex((s) => s.id === selection.id);
			select(at < 0 ? stores[0]?.id : stores[at + 1]?.id);
		},
		"open-file": openSelected,
		copy: () => {
			const named = name(selection.id);
			if (named === "") return;
			navigator.clipboard?.writeText(named).then(
				() => say(`copied ${named}`),
				() => say("the name could not be copied"),
			);
		},
		pan: (press) => {
			const dir = DIRECTIONS[press.replace("shift+", "")];
			const from = aim.current ?? camera;
			if (dir === undefined || from === undefined || bounds === undefined)
				return;
			moveTo(panned(from, dir, bounds, view));
		},
		"zoom-in": () => zoomBy(STEP),
		"zoom-out": () => zoomBy(1 / STEP),
		whole,
		frame: () =>
			selection.id === undefined
				? whole()
				: frameAround([selection.id, ...lit.cards], 1.3),
		module: (press) => {
			if (model === undefined || placement === undefined) return;
			const lane = moduleLanes(model, placement)[Number(press) - 1];
			if (lane !== undefined) frameLane(lane.id);
		},
		open: () => {
			const card = model?.cards.find((c) => c.id === selection.id);
			if (card?.kind === "flow") navigate(flowAddress(where, card.name));
		},
		arrangement: () =>
			look.set(
				"arrangement",
				ARRANGEMENTS.find((a) => a !== arrangement) ?? arrangement,
			),
		changes: () => toggle("changes"),
		coverage: () => toggle("coverage"),
		check: () =>
			model?.deviations.length === 0 && overlay !== "check"
				? say("check passes: it reports no deviation")
				: toggle("check"),
	};
	useActs(mode.kind === "browse" ? acts : {});

	const targets: Target[] =
		mode.kind === "jump" && placement !== undefined && camera !== undefined
			? placement.cards
					.map((c) => ({
						id: c.id,
						at: panePoint(camera, view, [c.box.x, c.box.y + c.box.h / 2]),
					}))
					.filter(
						({ at: [x, y] }) =>
							x >= 0 && y >= 10 && x <= view.w - 20 && y <= view.h - 10,
					)
					.map((t, i, all) => ({
						id: t.id,
						x: t.at[0],
						y: t.at[1],
						label:
							all.length <= JUMP_LETTERS.length
								? (JUMP_LETTERS[i] as string)
								: `${JUMP_LETTERS[Math.floor(i / JUMP_LETTERS.length)]}${JUMP_LETTERS[i % JUMP_LETTERS.length]}`,
					}))
			: [];
	const tooMany = targets.length > JUMP_LETTERS.length ** 2;

	useEffect(() => {
		if (mode.kind !== "jump") return;
		if (tooMany) {
			setMode(BROWSE);
			say("too many cards on screen: zoom in first");
			return;
		}
		const key = (e: KeyboardEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (!/^[a-z]$/.test(e.key)) return setMode(BROWSE);
			const typed = mode.typed + e.key;
			const hit = targets.find((t) => t.label === typed);
			if (hit !== undefined) {
				setMode(BROWSE);
				select(hit.id);
			} else if (targets.some((t) => t.label.startsWith(typed)))
				setMode({ kind: "jump", typed });
			else setMode(BROWSE);
		};
		document.addEventListener("keydown", key, true);
		return () => document.removeEventListener("keydown", key, true);
	});

	const pointerDown = (e: PointerEvent<SVGSVGElement>) => {
		if (e.button !== 0 || camera === undefined) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		const card =
			e.target instanceof Element
				? (e.target.closest<SVGElement>(".n, .selectable")?.dataset.id ??
					undefined)
				: undefined;
		drag.current = {
			x: e.clientX,
			y: e.clientY,
			from: camera,
			moved: false,
			...(card === undefined ? {} : { card }),
		};
	};
	const pointerMove = (e: PointerEvent<SVGSVGElement>) => {
		const d = drag.current;
		if (d === undefined || bounds === undefined) return;
		const dx = e.clientX - d.x;
		const dy = e.clientY - d.y;
		if (!d.moved && Math.hypot(dx, dy) < 4) return;
		d.moved = true;
		halt();
		setCamera(
			within(
				{ ...d.from, x: d.from.x - dx / d.from.k, y: d.from.y - dy / d.from.k },
				bounds,
				view,
			),
		);
	};
	const pointerUp = () => {
		const d = drag.current;
		drag.current = undefined;
		if (d === undefined || d.moved) return;
		select(d.card);
	};

	const routed = read === undefined ? undefined : readOf(read.routes);
	const lost =
		model === undefined ? 0 : model.unplaced.length + model.unjoined.length;
	const quiet: ReadonlySet<string> =
		model === undefined ? new Set() : drawnOnSelection(model);
	const line = said(reads, {
		reading: () => "reading the map…",
		failed: (why) => why,
		read: ({ routes }) =>
			said(routes, {
				reading: () => "laying out the connectors…",
				failed: (why) => `the connectors: ${why}`,
				read: ({ paths, found }) => {
					const quietly = paths.filter((p) => quiet.has(p.id)).length;
					return [
						`${counted(paths.length, "connector")}${quietly === 0 ? "" : `, ${quietly} of them drawn on selection`}`,
						...found.map((f) => `${f.named.length} found: ${f.says}`),
						...(lost > 0 ? [`${lost} not drawn whole`] : []),
					].join(" · ");
				},
			}),
	});
	const status =
		read?.stale !== undefined
			? `${line} · drawn as last read: ${read.stale}`
			: line;
	const walking =
		selection.walk >= 0 && model !== undefined && placement !== undefined
			? `${selection.walk + 1} of ${neighbours(model, placement.cards, selection.anchor ?? "").length} connected to ${name(selection.anchor)} · ] [ walk · esc back`
			: undefined;
	const classes = [
		"map",
		camera !== undefined && camera.k < FAR ? "lod-far" : "",
		selection.id !== undefined ? "dimming" : "",
		model?.stores.some((s) => s.id === selection.id) ||
		model?.cards.some((c) => c.id === selection.id && c.kind === "table")
			? "deep"
			: "",
		gliding ? "gliding" : "",
		marked !== undefined ? "diffing" : "",
		overlay === "coverage" ? "covering" : "",
	]
		.filter(Boolean)
		.join(" ");

	return (
		<main className="screen map-main" aria-label="the map">
			<section className="pane map-view" ref={pane}>
				<svg
					className={classes}
					aria-label="the map's cards"
					onPointerDown={pointerDown}
					onPointerMove={pointerMove}
					onPointerUp={pointerUp}
				>
					{model !== undefined &&
						placement !== undefined &&
						camera !== undefined && (
							<g transform={transformOf(camera, view)}>
								<MapDrawing
									model={model}
									placement={placement}
									paths={routed?.paths ?? []}
									selected={selection.id}
									lit={lit}
									measure={measure}
									{...(marked === undefined ? {} : { marks: marked })}
								/>
							</g>
						)}
				</svg>
				{read === undefined && <p className="map-note">{status}</p>}
				{overlay === "coverage" &&
					model !== undefined &&
					placement !== undefined &&
					camera !== undefined && (
						<CoverageTags
							model={model}
							placement={placement}
							camera={camera}
							view={view}
							frameLane={frameLane}
						/>
					)}
				<MapTools
					arrangement={arrangement}
					zoom={camera?.k ?? 1}
					walking={walking}
					overlay={overlay}
					changes={changeCount}
					optedOut={model?.project.coverage?.optedOut}
					deviations={model?.deviations.length ?? 0}
					act={tool}
				/>
				{overlay === "changes" && (
					<ChangesPanel
						changes={changes}
						deviations={model?.deviations.length ?? 0}
						waiting={
							read?.stale ?? "reading the changes against the main branch…"
						}
						place={choosePlace}
						check={toggleCheck}
					/>
				)}
				{overlay === "check" && model !== undefined && (
					<CheckPanel model={model} choose={choosePlace} />
				)}
				{overlay === "coverage" && (
					<CoveragePanel coverage={coverage} frameLane={chooseLane} />
				)}
			</section>
			<div className="map-side">
				{model !== undefined && placement !== undefined && (
					<MapPanel
						model={model}
						placement={placement}
						selected={selection.id}
						choose={(id) => select(id, { frame: true })}
						frameLane={frameLane}
						openFile={openSelected}
					/>
				)}
				{model !== undefined &&
					placement !== undefined &&
					camera !== undefined &&
					bounds !== undefined && (
						<Overview
							model={model}
							placement={placement}
							camera={camera}
							view={view}
							selected={selection.id}
							centre={(x, y) => {
								halt();
								setCamera((c) => c && within({ ...c, x, y }, bounds, view));
							}}
							status={
								unwatched === undefined
									? status
									: `${status} · the tree is not watched: ${unwatched}`
							}
						/>
					)}
			</div>
			{mode.kind === "jump" &&
				targets
					.filter((t) => t.label.startsWith(mode.typed))
					.map((t) => (
						<JumpMark
							key={t.id}
							pane={pane.current}
							target={t}
							typed={mode.typed}
						/>
					))}
			{toast}
		</main>
	);
}

function JumpMark({
	pane,
	target,
	typed,
}: {
	pane: HTMLElement | null;
	target: Target;
	typed: string;
}) {
	const r = pane?.getBoundingClientRect();
	const left = (r?.left ?? 0) + target.x;
	const top = (r?.top ?? 0) + target.y;
	return (
		<div className="jump" style={{ left, top }}>
			<b>{typed}</b>
			{target.label.slice(typed.length)}
		</div>
	);
}
