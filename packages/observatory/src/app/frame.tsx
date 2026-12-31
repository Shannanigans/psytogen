import type { CheckOutput } from "@psytogen/mapper";
import {
	createContext,
	Fragment,
	type ReactNode,
	Suspense,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	Link,
	Outlet,
	useLocation,
	useNavigate,
	useParams,
} from "react-router";
import {
	type Act,
	type Dialog,
	GESTURES,
	type Gesture,
	KEYS,
	SCREENS,
	type Screen,
} from "../frame.js";
import type { MapPlaced } from "../map-answers.js";
import { readOf, said } from "../reading.js";
import type {
	DatabaseRead,
	EvalsRead,
	OffersRead,
	RootRead,
	WorktreeRow,
} from "../reads.js";
import {
	evalAddress,
	flowAddress,
	instanceAddress,
	screenAddress,
	type Where,
	whereOf,
} from "./addresses.js";
import { FlowsViewProvider, useFlowsView } from "./flows-view.js";
import { countWords, whole } from "./instances.js";
import { InstancesViewProvider, useInstancesView } from "./instances-view.js";
import {
	type Bound,
	faces,
	held,
	keyName,
	keyOf,
	type Place,
	pressFaces,
} from "./keys.js";
import { LookProvider, type Mode, useLook } from "./look.js";
import { MapViewProvider, useMapView } from "./map-view.js";
import type { PaletteGo } from "./palette-rows.js";
import {
	EventsProvider,
	useEvalsTold,
	useEvents,
	useJournal,
	useRead,
	useWhere,
} from "./served.js";
import { DRAWS_MACHINE, drawsScreen, pageSource } from "./source.js";
import type { Scheme } from "./themes.js";
import { counted } from "./words.js";
import {
	place,
	searchFor,
	useWorktrees,
	WatchingRead,
	WorktreesDialog,
	watchedAt,
} from "./worktrees.js";

type PaletteShown = typeof import("./palette.js").Palette;

type Tab = Exclude<(typeof SCREENS)[number], { place: "inside" }>;

export type Acts = Partial<Record<Act, (press: string) => void>>;

const ActsContext = createContext<
	(acts: Acts | undefined, unoffered?: readonly Act[]) => void
>(() => {});

const PaletteContext = createContext<{
	readonly open: (cardsAlone: boolean) => void;
	readonly hold: (placed: MapPlaced | undefined) => void;
}>({ open: () => {}, hold: () => {} });

export const usePalette = () => useContext(PaletteContext).open;

export function useHeldMap(placed: MapPlaced | undefined): void {
	const { hold } = useContext(PaletteContext);
	useEffect(() => {
		hold(placed);
		return () => hold(undefined);
	}, [hold, placed]);
}

const DialogContext = createContext<(dialog: Dialog | "none") => void>(
	() => {},
);

export function useScreenDialog(dialog: Dialog, open: boolean): void {
	const set = useContext(DialogContext);
	// A layout effect: a passive one runs after the dialog is drawn, and a key pressed before it reaches the screen.
	useLayoutEffect(() => {
		if (!open) return;
		set(dialog);
		return () => set("none");
	}, [set, dialog, open]);
}

export function useActs(acts: Acts, unoffered: readonly Act[] = []): void {
	const register = useContext(ActsContext);
	useLayoutEffect(() => {
		register(acts, unoffered);
		return () => register(undefined);
	});
}

const barShows = (
	act: Act,
	deviations: number,
	cases: boolean | undefined,
): boolean =>
	(act !== "check" || deviations > 0) && (act !== "add-case" || cases === true);

type Shown = { press: string; kbds: string[]; says: string };

function merged(keys: readonly Bound[], says: (k: Bound) => string): Shown[][] {
	const out: { k: Bound[]; says: string }[] = [];
	for (const k of keys) {
		const last = out.at(-1);
		if (last?.says === says(k)) last.k.push(k);
		else out.push({ k: [k], says: says(k) });
	}
	return out.map(({ k, says }) =>
		k.map((key) => {
			const press = key.press[0] ?? "";
			return { press, kbds: pressFaces(key.press), says };
		}),
	);
}

export function Frame() {
	const { project = "" } = useParams();
	return (
		<LookProvider project={project}>
			<EventsProvider project={project}>
				<MapViewProvider>
					<InstancesViewProvider>
						<FlowsViewProvider>
							<Framed project={project} />
						</FlowsViewProvider>
					</InstancesViewProvider>
				</MapViewProvider>
			</EventsProvider>
		</LookProvider>
	);
}

function Framed({ project }: { project: string }) {
	const look = useLook();
	const navigate = useNavigate();
	const parts = useLocation().pathname.split("/").filter(Boolean);
	const segment =
		parts[1] === "instances" && parts[2] !== undefined ? "instance" : parts[1];
	const shown = SCREENS.find((s) => s.path === segment);
	const screen = shown?.path;
	const tabbed =
		shown !== undefined && "within" in shown ? shown.within : screen;
	const where = useWhere();
	const [dialog, setDialog] = useState<Dialog | "none">("none");
	const closeKeys = useCallback(() => setDialog("none"), []);
	const [asked, setAsked] = useState(0);
	const trees = useWorktrees(project, asked);
	const listed = readOf(trees) ?? [];
	const [at, setAt] = useState(0);
	const openWorktrees = () => {
		setAt(Math.max(0, watchedAt(listed, where)));
		setAsked((a) => a + 1);
		setDialog("worktrees");
	};
	const watch = (row: WorktreeRow | undefined) => {
		const search = row === undefined ? undefined : searchFor(row);
		if (search === undefined) return;
		setDialog("none");
		navigate({ search });
	};
	const screenActs = useRef<Acts | undefined>(undefined);
	const unoffered = useRef<readonly Act[]>([]);
	const [cardsAlone, setCardsAlone] = useState(false);
	const [Palette, setPalette] = useState<PaletteShown>();
	useEffect(() => {
		let live = true;
		// Loaded at once, not on the first ⌘K, so the keys typed after it reach the field.
		import("./palette.js").then((m) => live && setPalette(() => m.Palette));
		return () => {
			live = false;
		};
	}, []);
	const openPalette = useCallback((alone: boolean) => {
		setCardsAlone(alone);
		setDialog("palette");
	}, []);
	const heldMap = useRef<MapPlaced | undefined>(undefined);
	const paletteHeld = useMemo(
		() => ({
			open: openPalette,
			hold: (placed: MapPlaced | undefined) => {
				heldMap.current = placed;
			},
		}),
		[openPalette],
	);
	const { deviations } = useMapView();
	const instance = useInstancesView().view.shown;
	const pending = useRef<{ key: string; timer: number } | undefined>(undefined);
	const frameActs: Acts = {
		map: () => navigate(screenAddress(where, "map")),
		flows: () => navigate(screenAddress(where, "flows")),
		instances: () => navigate(screenAddress(where, "instances")),
		agents: () => navigate(screenAddress(where, "agents")),
		users: () => navigate(screenAddress(where, "users")),
		evals: () => navigate(screenAddress(where, "evals")),
		settings: () => navigate(screenAddress(where, "settings")),
		watching: openWorktrees,
		sidebar: () =>
			look.set(
				"sidebar",
				look.sidebar === "expanded" ? "collapsed" : "expanded",
			),
		mode: () => look.turnMode(document.querySelector("button.mode")),
		keys: () => setDialog("keys"),
		palette: () => openPalette(false),
		project: () => setDialog("project"),
		"project-choose": () => setDialog("none"),
		"project-close": () => setDialog("none"),
		close: () => setDialog("none"),
		"worktree-up": () => setAt((a) => Math.max(0, a - 1)),
		"worktree-down": () =>
			setAt((a) => Math.min(Math.max(0, listed.length - 1), a + 1)),
		watch: () => watch(listed[at]),
		unchosen: () => setDialog("none"),
	};

	useEffect(() => {
		if (screen !== undefined)
			document.title = `Psytogen observatory · ${screen}`;
	}, [screen]);

	useEffect(() => {
		const place: Place | undefined = dialog === "none" ? screen : dialog;
		const down = (e: KeyboardEvent) => {
			if (place === undefined) return;
			if (e.target instanceof Element && e.target.closest("input, textarea"))
				return;
			const keys = held(place);
			const name = keyName(e);
			if (
				e.target instanceof HTMLButtonElement &&
				(name === "enter" || name === "space") &&
				keys.find((k) => k.press.includes(name))?.over !== true
			)
				return;
			const run = (press: string): boolean => {
				const key = keys.find((k) => k.press.includes(press));
				if (key === undefined) return false;
				e.preventDefault();
				(frameActs[key.act] ?? screenActs.current?.[key.act])?.(press);
				return true;
			};
			const was = pending.current;
			if (was !== undefined) {
				clearTimeout(was.timer);
				pending.current = undefined;
				if (run(`${was.key} ${name}`)) return;
			}
			if (keys.some((k) => k.press.some((p) => p.startsWith(`${name} `)))) {
				e.preventDefault();
				pending.current = {
					key: name,
					timer: window.setTimeout(() => {
						pending.current = undefined;
					}, 900),
				};
				return;
			}
			run(name);
		};
		document.addEventListener("keydown", down);
		return () => document.removeEventListener("keydown", down);
	});

	const readouts = useRef<HTMLDivElement>(null);
	useWhole(readouts, ":scope > .ro");

	const offered = (act: Act): boolean =>
		(frameActs[act] !== undefined || screenActs.current?.[act] !== undefined) &&
		!unoffered.current.includes(act) &&
		barShows(act, deviations?.length ?? 0, instance?.cases);
	const goTo = (go: PaletteGo) => {
		setDialog("none");
		if (go.to === "act")
			(frameActs[go.act] ?? screenActs.current?.[go.act])?.(go.press);
		else if (go.to === "mode") look.set("mode", go.mode);
		else if (go.to === "screen") navigate(screenAddress(where, go.screen));
		else if (go.to === "card")
			navigate(screenAddress(where, "map"), { state: { card: go.id } });
		else if (go.to === "flow") navigate(flowAddress(where, go.name));
		else if (go.to === "eval") navigate(evalAddress(where, go.name));
		else navigate(instanceAddress(where, go.id));
	};

	return (
		<ActsContext.Provider
			value={(acts, off) => {
				screenActs.current = acts;
				unoffered.current = off ?? [];
			}}
		>
			<DialogContext.Provider value={setDialog}>
				<PaletteContext.Provider value={paletteHeld}>
					<div className={look.ready ? "frame drawn" : "frame"}>
						<Sidebar where={where} current={tabbed} />
						<header className="top">
							<button
								type="button"
								className="ctx"
								data-key={keyOf("project")}
								aria-haspopup="dialog"
								title={`the project · ${faces(keyOf("project")).join(" ")}`}
								onClick={() => setDialog("project")}
							>
								<span className="label">Project</span>
								<span className="val">
									{project}
									<span className="caret">▾</span>
								</span>
							</button>
							<div className="readouts" ref={readouts}>
								<ThemeRead />
								{screen === "evals" ? (
									<EvalsReadouts where={where} />
								) : !DRAWS_MACHINE ? (
									<CheckFigures where={where} onMap={screen === "map"} />
								) : screen === "instance" ? (
									<InstanceReadouts project={project} />
								) : screen === "users" || screen === "agents" ? (
									<>
										<ReadAsReadout where={where} />
										<DatabaseReadout project={project} />
									</>
								) : screen === "flows" ? (
									<>
										<FlowsReadout />
										<DatabaseReadout project={project} />
									</>
								) : (
									<>
										<CheckFigures where={where} onMap={screen === "map"} />
										<DatabaseReadout project={project} />
									</>
								)}
							</div>
							<div className="top-right">
								{DRAWS_MACHINE && (
									<WatchingRead
										rows={trees}
										where={where}
										open={openWorktrees}
									/>
								)}
								<ModeButton
									mode={look.settings.mode}
									scheme={look.scheme}
									turn={look.turnMode}
								/>
							</div>
						</header>
						<Suspense fallback={null}>
							<Outlet />
						</Suspense>
						{screen !== undefined && <KeyBar screen={screen} />}
						{dialog === "keys" && screen !== undefined && (
							<KeysHelp screen={screen} close={closeKeys} />
						)}
						{dialog === "palette" &&
							screen !== undefined &&
							Palette !== undefined && (
								<Palette
									where={where}
									screen={screen}
									cardsAlone={cardsAlone}
									held={heldMap.current}
									keys={held(screen)}
									offered={offered}
									go={goTo}
									close={closeKeys}
								/>
							)}
						{dialog === "project" && (
							<ProjectDialog
								project={project}
								where={where}
								close={closeKeys}
							/>
						)}
						{dialog === "worktrees" && (
							<WorktreesDialog
								project={project}
								rows={trees}
								where={where}
								at={at}
								choose={watch}
								close={closeKeys}
							/>
						)}
					</div>
				</PaletteContext.Provider>
			</DialogContext.Provider>
		</ActsContext.Provider>
	);
}

function Sidebar({
	where,
	current,
}: {
	where: Where;
	current: Screen | undefined;
}) {
	const look = useLook();
	const expanded = look.sidebar === "expanded";
	const toggle = keyOf("sidebar");
	const entry = (s: Tab) => {
		const key = keyOf(s.path);
		return (
			<Link
				key={s.path}
				className={s.place === "end" ? "side-link foot" : "side-link"}
				aria-current={s.path === current ? "page" : undefined}
				aria-label={s.title}
				title={expanded ? undefined : `${s.title} · ${faces(key).join(" ")}`}
				data-key={key}
				to={screenAddress(where, s.path)}
			>
				{expanded ? (
					<>
						{s.title}
						<span className="lowv">{key}</span>
					</>
				) : (
					key.split(" ").at(-1)
				)}
			</Link>
		);
	};
	return (
		<aside className={expanded ? "sidebar" : "sidebar collapsed"}>
			<div
				className="brand"
				title={expanded ? undefined : "Psytogen observatory"}
			>
				<div className="word">{expanded ? "Psytogen" : "P"}</div>
				{expanded && <div className="sub">observatory</div>}
			</div>
			<nav id="sidebar-screens" aria-label="the project's screens">
				{SCREENS.filter(
					(s): s is Tab => s.place !== "inside" && drawsScreen(s.path),
				).map(entry)}
			</nav>
			<button
				type="button"
				className="side-toggle"
				aria-expanded={expanded}
				aria-controls="sidebar-screens"
				aria-label="the sidebar"
				title={`${expanded ? "collapse" : "expand"} the sidebar · ${faces(toggle).join(" ")}`}
				data-key={toggle}
				onClick={() => look.set("sidebar", expanded ? "collapsed" : "expanded")}
			>
				<kbd>{faces(toggle).join(" ")}</kbd>
				{expanded && <span className="label">Collapse</span>}
			</button>
		</aside>
	);
}

function useWhole(
	bar: { readonly current: HTMLElement | null },
	parts: string,
) {
	useLayoutEffect(() => {
		const el = bar.current;
		if (el === null) return;
		const fit = () => {
			const shown = [...el.querySelectorAll<HTMLElement>(parts)].reverse();
			for (const r of shown) r.hidden = false;
			const red = (r: HTMLElement) =>
				r.classList.contains("warn") || r.querySelector(".deviates") !== null;
			const act = (r: HTMLElement) => r.classList.contains("act");
			let over =
				shown.reduce((n, r) => n + r.getBoundingClientRect().width, 0) -
				el.clientWidth;
			for (const r of [
				...shown.filter((r) => !red(r) && !act(r)),
				...shown.filter((r) => !red(r) && act(r)),
				...shown.filter(red),
			]) {
				if (over <= 0) break;
				over -= r.getBoundingClientRect().width;
				r.hidden = true;
			}
		};
		fit();
		const sized = new ResizeObserver(fit);
		sized.observe(el);
		const changed = new MutationObserver(fit);
		changed.observe(el, {
			childList: true,
			subtree: true,
			characterData: true,
			attributeFilter: ["class"],
		});
		return () => {
			sized.disconnect();
			changed.disconnect();
		};
	}, [bar, parts]);
}

const MODE_ICONS: Readonly<Record<Mode, ReactNode>> = {
	light: (
		<>
			<circle className="stroke" cx={8} cy={8} r={3} />
			<path
				className="stroke"
				d="M8 1V3M8 13V15M1 8H3M13 8H15M3.05 3.05L4.46 4.46M11.54 11.54L12.95 12.95M3.05 12.95L4.46 11.54M11.54 4.46L12.95 3.05"
			/>
		</>
	),
	dark: (
		<path
			className="stroke"
			d="M6.93 2.1A6 6 0 1 0 13.9 9.07A5 5 0 0 1 6.93 2.1Z"
		/>
	),
	system: (
		<>
			<circle className="stroke" cx={6} cy={6} r={4.75} />
			<path className="solid" d="M6 1.25A4.75 4.75 0 0 0 6 10.75Z" />
			<path
				className="stroke"
				d="M10 15.25L12.75 8.75L15.5 15.25M11.05 12.75H14.45"
			/>
		</>
	),
};

const modeNamed = (mode: Mode, scheme: Scheme): string =>
	mode === "system" ? `Theme: system (currently ${scheme})` : `Theme: ${mode}`;

export function ModeButton({
	mode,
	scheme,
	turn,
}: {
	mode: Mode;
	scheme: Scheme;
	turn: (from: Element) => void;
}) {
	const named = modeNamed(mode, scheme);
	return (
		<button
			type="button"
			className="mode"
			data-key={keyOf("mode")}
			data-mode={mode}
			aria-label={named}
			title={`${named} · ${faces(keyOf("mode")).join(" ")}`}
			onClick={(e) => turn(e.currentTarget)}
		>
			<svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
				{MODE_ICONS[mode]}
			</svg>
		</button>
	);
}

export function CheckReadout({
	deviations,
	unaccepted,
	pressed,
	open,
}: {
	deviations: number;
	unaccepted: number;
	pressed: boolean;
	open: () => void;
}) {
	const verdict = (
		<>
			<span className="label">Check</span>
			<span className="val">
				{deviations === 0 ? (
					"passes"
				) : (
					<span className="deviates">{counted(deviations, "deviation")}</span>
				)}
				{unaccepted > 0 && (
					<>
						{" · "}
						<span className="am">
							{counted(unaccepted, "eval")} with no accepted result
						</span>
					</>
				)}
			</span>
		</>
	);
	return deviations === 0 ? (
		<div className="ro" title="what psytogen check says of the tree">
			{verdict}
		</div>
	) : (
		<button
			type="button"
			className="ro ro-act"
			data-key={keyOf("check")}
			aria-pressed={pressed}
			title={`what psytogen check says of the tree, each deviation · ${faces(keyOf("check")).join(" ")}`}
			onClick={open}
		>
			{verdict}
		</button>
	);
}

function CheckFigures({ where, onMap }: { where: Where; onMap: boolean }) {
	const { mapped, overlay, setOverlay, deviations } = useMapView();
	const navigate = useNavigate();
	const check = useRead<Pick<CheckOutput, "coverage" | "report">>(
		where,
		mapped,
		["check"],
	);
	return said(check, {
		reading: () => null,
		failed: () => null,
		read: ({ coverage, report }) => (
			<>
				{onMap && deviations !== undefined && (
					<CheckReadout
						deviations={deviations.length}
						unaccepted={report.unaccepted?.length ?? 0}
						pressed={overlay === "check"}
						open={() =>
							setOverlay((was) => (was === "check" ? undefined : "check"))
						}
					/>
				)}
				<button
					type="button"
					className="ro ro-act"
					data-key={keyOf("coverage")}
					aria-pressed={overlay === "coverage"}
					title={`coverage over the map · ${faces(keyOf("coverage")).join(" ")}`}
					onClick={() => {
						setOverlay((was) => (was === "coverage" ? undefined : "coverage"));
						navigate(screenAddress(where, "map"));
					}}
				>
					<span className="label">Coverage</span>
					<span className="val">
						{coverage.managed} of {coverage.total} files
					</span>
				</button>
			</>
		),
	});
}

function ReadAsReadout({ where }: { where: Where }) {
	const by = readOf(useRead<OffersRead>(where, 0, ["offers"]))?.by;
	if (by === undefined) return null;
	return (
		<div
			className="ro"
			title="the person the project's own read runs as: psytogen view --by"
		>
			<span className="label">Read as</span>
			<span className={by === null ? "val lowv" : "val"}>{by ?? "nobody"}</span>
		</div>
	);
}

function DatabaseReadout({ project }: { project: string }) {
	const { changes } = useEvents();
	const journal = useJournal();
	const where = useMemo(() => whereOf(project), [project]);
	const database = useRead<DatabaseRead>(where, changes + journal, [
		"database",
	]);
	return said(database, {
		reading: () => null,
		failed: (line) => (
			<div className="ro warn" title={line}>
				<span className="label">Database</span>
				<span className="val">not read</span>
			</div>
		),
		read: (read) =>
			read.database === "answering" ? (
				<>
					<div className="ro" title="the database psytogen view reads">
						<span className="label">Database</span>
						<span className="val">{place(read.at)}</span>
					</div>
					<Live live={read.live} />
				</>
			) : (
				<div
					className={read.database === "no journal" ? "ro" : "ro warn"}
					title={read.database === "no journal" ? undefined : read.line}
				>
					<span className="label">Database</span>
					<span className="val">
						{read.database === "not answering" && read.at !== null
							? `${place(read.at)} · `
							: ""}
						{read.database}
					</span>
				</div>
			),
	});
}

function Live({ live }: { live: boolean }) {
	return (
		<div className="ro">
			<span className="label">Live</span>
			<span className="val">
				<span className={live ? "pip" : "pip off"} />
				{live ? "following" : "not following"}
			</span>
		</div>
	);
}

function EvalsReadouts({ where }: { where: Where }) {
	const { changes } = useEvents();
	const evals = useRead<EvalsRead>(where, changes + useEvalsTold(), ["evals"]);
	const read = readOf(evals);
	if (read === undefined) return null;
	const unaccepted = read.evals.filter((e) => e.unaccepted).length;
	const runs = read.evals.reduce((n, e) => n + e.runFiles, 0);
	return (
		<>
			<div className="ro">
				<span className="label">Evals</span>
				<span className="val">{read.evals.length} declared</span>
			</div>
			<div className="ro">
				<span className="label">No accepted result</span>
				<span className={unaccepted > 0 ? "val am" : "val"}>
					{unaccepted > 0 ? unaccepted : "none"}
				</span>
			</div>
			{DRAWS_MACHINE && (
				<div className="ro">
					<span className="label">Runs here</span>
					<span className="val">
						{runs} in {read.runs}/
					</span>
				</div>
			)}
		</>
	);
}

function InstanceReadouts({ project }: { project: string }) {
	const { changes } = useEvents();
	const journal = useJournal();
	const where = useMemo(() => whereOf(project), [project]);
	const database = readOf(
		useRead<DatabaseRead>(where, changes + journal, ["database"]),
	);
	const { shown } = useInstancesView().view;
	return (
		<>
			<div className="ro" title="the instance shown">
				<span className="label">Instance</span>
				<span className="val">{shown?.id ?? "–"}</span>
			</div>
			<div className="ro">
				<span className="label">Head</span>
				<span className="val">
					{shown?.head === undefined ? "–" : `seq ${shown.head}`}
				</span>
			</div>
			{database?.database === "answering" && <Live live={database.live} />}
		</>
	);
}

function FlowsReadout() {
	const { shown } = useFlowsView();
	if (shown === undefined) return null;
	return (
		<div className="ro" title="the flows the map reads">
			<span className="label">Flows</span>
			<span className="val">
				{whole(shown.flows)}
				{shown.open === undefined
					? ""
					: ` · ${countWords(shown.open)} instances open`}
			</span>
		</div>
	);
}

function ThemeRead() {
	const { reads } = useLook();
	return said(reads, {
		reading: () => null,
		failed: (line) => <span className="ro warn">no theme: {line}</span>,
		read: () => null,
	});
}

const groupOf = (k: Bound) => k.group ?? k.on;

const ACTS = "acts";

function KeyBar({ screen }: { screen: Screen }) {
	const { deviations } = useMapView();
	const instance = useInstancesView().view.shown;
	const shown = held(screen).filter(
		(k) =>
			k.bar !== undefined &&
			barShows(k.act, deviations?.length ?? 0, instance?.cases),
	);
	const own = shown.filter((k) => k.on === screen);
	const groups = [
		...[...new Set(own.map(groupOf))].map((group) => ({
			acts: group === ACTS,
			keys: own.filter((k) => groupOf(k) === group),
		})),
		{
			acts: false,
			keys: shown.filter((k) => k.on === "everywhere" && k.right === undefined),
		},
	]
		.map(({ acts, keys }) =>
			merged(keys, (k) => k.bar ?? "").map((same) => ({
				acts,
				kbds:
					same.length > 1
						? [same.map((s) => faces(s.press).join("")).join("")]
						: (same[0]?.kbds ?? []),
				says: same[0]?.says ?? "",
			})),
		)
		.filter((group) => group.length > 0);
	const keys = useRef<HTMLDivElement>(null);
	useWhole(keys, ":scope > .grp");
	return (
		<footer className="keybar">
			<div className="keys" ref={keys}>
				{groups.map((group, i) => (
					<Fragment key={group[0]?.says}>
						{group.map(({ acts, kbds, says }, j) => (
							<span
								className={`grp${i > 0 && j === 0 ? " lead" : ""}${acts ? " act" : ""}`}
								key={says}
							>
								{kbds.map((kbd) => (
									<kbd key={kbd}>{kbd}</kbd>
								))}
								<span>{says}</span>
							</span>
						))}
					</Fragment>
				))}
			</div>
			<span className="right">
				{shown
					.filter((k) => k.right)
					.map((k, i) => (
						<Fragment key={k.act}>
							{i > 0 && " · "}
							{faces(k.press[0] ?? "").map((kbd) => (
								<kbd key={kbd}>{kbd}</kbd>
							))}{" "}
							{k.bar}
						</Fragment>
					))}
			</span>
		</footer>
	);
}

type Badge = {
	key: string;
	left: number;
	top: number;
	at: "on" | "below" | "beside";
};

function Gestured({ gesture }: { gesture: Gesture }) {
	if (gesture.drawn === "chip")
		return <span className="chip">{gesture.gesture}</span>;
	const tones = gesture.drawn?.split(" ");
	if (tones === undefined) return <kbd>{gesture.gesture}</kbd>;
	return (
		<span className="marks">
			{gesture.gesture.split(" ").map((glyph, i) => (
				<span key={glyph} className={`mk ${tones[i] ?? ""}`}>
					{glyph}
				</span>
			))}
		</span>
	);
}

function KeysHelp({ screen, close }: { screen: Screen; close: () => void }) {
	const [badges, setBadges] = useState<Badge[]>([]);
	useEffect(() => {
		setBadges(
			[...document.querySelectorAll<HTMLElement>("[data-key]")].flatMap(
				(el) => {
					const r = el.getBoundingClientRect();
					const key = el.dataset.key ?? "";
					if (!r.width || r.bottom < 0 || r.top > innerHeight) return [];
					const at =
						el.closest("header.top") !== null
							? "below"
							: el.closest(".sidebar") !== null
								? "beside"
								: "on";
					return [
						{
							key,
							left: at === "beside" ? r.right : r.left,
							top:
								at === "below"
									? r.bottom
									: at === "beside"
										? r.top + r.height / 2
										: r.top,
							at,
						},
					];
				},
			),
		);
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, [close]);
	const keys = held(screen).filter((k) => k.on !== "keys");
	const gestures = GESTURES.filter((g) => g.on === screen);
	const titles = [
		...new Set([...gestures.map((g) => g.group), ...keys.map(groupOf)]),
	];
	const own = titles.filter((t) => t !== "everywhere").map((t) => [t]);
	const columns = own.length > 0 ? own : [[]];
	columns.at(-1)?.push("everywhere");
	const closing = KEYS.find((k) => k.act === "close");
	return (
		<>
			<div className="scrim keys-scrim">
				<div className="canopy help" role="dialog" aria-label="keys">
					<div className="pane-head">
						<span className="title">Keys</span>
						<span className="meta">
							one meaning each, on every screen · a capital letter changes
							something and asks first
						</span>
					</div>
					<div className="cols">
						{columns.map((groups) => (
							<div className="col" key={groups.join()}>
								{groups.map((title) => (
									<Fragment key={title}>
										<h3 className="label">{title}</h3>
										{gestures
											.filter((g) => g.group === title)
											.map((g) => (
												<div className="kv" key={g.gesture}>
													<span>
														<Gestured gesture={g} />
													</span>
													<span>{g.help}</span>
												</div>
											))}
										{merged(
											keys.filter((k) => groupOf(k) === title),
											(k) => k.help,
										).map((same) => (
											<div className="kv" key={same[0]?.says}>
												<span>
													{same
														.flatMap((s) =>
															s.kbds.map((kbd) => ({
																kbd,
																at: `${s.press}:${kbd}`,
															})),
														)
														.map(({ kbd, at }, i) => (
															<Fragment key={at}>
																{i > 0 && " "}
																<kbd>{kbd}</kbd>
															</Fragment>
														))}
												</span>
												<span>{same[0]?.says}</span>
											</div>
										))}
									</Fragment>
								))}
							</div>
						))}
					</div>
					<div className="foot">
						<span>
							{closing?.press.map((press, i) => (
								<Fragment key={press}>
									{i > 0 && " or "}
									<kbd>{faces(press).join(" ")}</kbd>
								</Fragment>
							))}{" "}
							{closing?.help}
						</span>
						<span>
							the badges on screen: the key that acts on what they sit on
						</span>
					</div>
				</div>
			</div>
			{badges.map((b) => (
				<div
					key={`${b.key}${b.left}`}
					className={b.at === "on" ? "hint-badge" : `hint-badge ${b.at}`}
					style={{ left: b.left, top: b.top }}
				>
					{faces(b.key).map((kbd) => (
						<kbd key={kbd}>{kbd}</kbd>
					))}
				</div>
			))}
		</>
	);
}

function ProjectDialog({
	project,
	where,
	close,
}: {
	project: string;
	where: Where;
	close: () => void;
}) {
	useEffect(() => {
		const away = (e: MouseEvent) => {
			if (
				!(e.target instanceof Element) ||
				e.target.closest(".projects") === null
			)
				close();
		};
		document.addEventListener("mousedown", away);
		return () => document.removeEventListener("mousedown", away);
	}, [close]);
	const by = pageSource();
	const rooted = readOf(
		useRead<RootRead>(where, 0, by.kind === "served" ? ["root"] : undefined),
	);
	const foot = held("project").filter((k) => k.bar !== undefined);
	return (
		<div className="scrim">
			<div className="canopy projects" role="dialog" aria-label="Project">
				<div className="pane-head">
					<span className="title">Project</span>
					<span className="meta">1 project</span>
				</div>
				{by.kind === "served" ? (
					<div className="note">
						The project every screen reads: its map, flows, instances and evals.{" "}
						<span className="v">psytogen view</span> serves the one it was
						started in.
					</div>
				) : (
					<div className="note">
						The project this file holds: its map and its check, as{" "}
						<span className="v">psytogen {by.by}</span> wrote them.
					</div>
				)}
				<div className="list" role="listbox" aria-label="the projects">
					<button
						type="button"
						role="option"
						aria-selected
						className="pick project sel"
						onClick={close}
					>
						<span className="on">●</span>
						<span className="two">
							<span className="v">{project}</span>
							<small>real manifest</small>
						</span>
						{by.kind === "served" ? (
							<span className="two">
								<span title={rooted?.shown}>{rooted?.shown ?? "…"}</span>
								<small>the root psytogen view maps</small>
							</span>
						) : (
							<span className="two">
								<span>a written page</span>
								<small>psytogen {by.by} --format html</small>
							</span>
						)}
					</button>
				</div>
				<div className="foot">
					{foot.map((k) => (
						<span key={k.act}>
							<kbd>{faces(k.press[0] ?? "").join(" ")}</kbd> {k.bar}
						</span>
					))}
				</div>
			</div>
		</div>
	);
}
