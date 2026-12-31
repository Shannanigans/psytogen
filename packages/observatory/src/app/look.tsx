import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import {
	ARRANGEMENTS,
	type Arrangement,
	CONNECTORS,
	type ConnectorStyle,
	type ThemePlace,
} from "../frame.js";
import {
	failedAs,
	READING,
	type Reading,
	readAs,
	readOf,
	said,
} from "../reading.js";
import { whereOf } from "./addresses.js";
import { EDITORS, type Editor } from "./editor.js";
import { answered, lineOf, read as served, themeHref } from "./served.js";
import {
	DEFAULT_THEME,
	type Drawn,
	drawnOf,
	propertiesOf,
	type Scheme,
	type Theme,
	type ThemeFile,
	themesOf,
} from "./themes.js";

export const MODES = [
	{ mode: "light", name: "Light" },
	{ mode: "dark", name: "Dark" },
	{ mode: "system", name: "System" },
] as const;

export type Mode = (typeof MODES)[number]["mode"];

export const NEXT_MODE: Readonly<Record<Mode, Mode>> = {
	light: "dark",
	dark: "system",
	system: "light",
};

const SIDEBARS = ["expanded", "collapsed", "by width"] as const;

type Sidebar = (typeof SIDEBARS)[number];

type SidebarDrawn = Exclude<Sidebar, "by width">;

const WIDE = "(min-width: 1440px)";

export type Settings = {
	theme: string;
	mode: Mode;
	connectors: ConnectorStyle;
	arrangement: Arrangement;
	sidebar: Sidebar;
	editor: Editor;
};

const STORED: Readonly<Record<keyof Settings, string>> = {
	theme: "obs.theme",
	mode: "obs.mode",
	connectors: "obs.connectors",
	arrangement: "obs.arrangement",
	sidebar: "obs.sidebar",
	editor: "obs.editor",
};

const DEFAULTS: Settings = {
	theme: DEFAULT_THEME,
	mode: "system",
	connectors: CONNECTORS.default,
	arrangement: ARRANGEMENTS[0],
	sidebar: "by width",
	editor: "none",
};

function stored(name: keyof Settings): string | null {
	try {
		return localStorage.getItem(STORED[name]);
	} catch {
		return null;
	}
}

function storedSettings(): Settings {
	const mode = MODES.find((m) => m.mode === stored("mode"))?.mode;
	const connectors = CONNECTORS.styles.find(
		(s) => s.style === stored("connectors"),
	)?.style;
	const arrangement = ARRANGEMENTS.find((a) => a === stored("arrangement"));
	const sidebar = SIDEBARS.find((s) => s === stored("sidebar"));
	const editor = EDITORS.find((e) => e.editor === stored("editor"))?.editor;
	return {
		theme: stored("theme") ?? DEFAULTS.theme,
		mode: mode ?? DEFAULTS.mode,
		connectors: connectors ?? DEFAULTS.connectors,
		arrangement: arrangement ?? DEFAULTS.arrangement,
		sidebar: sidebar ?? DEFAULTS.sidebar,
		editor: editor ?? DEFAULTS.editor,
	};
}

export type ThemeReads = Reading<{
	readonly files: readonly ThemeFile[];
	readonly generation: number;
}>;

type Offers = { reads: readonly string[] };

function useThemeReads(key: string): ThemeReads {
	const [reads, setReads] = useState<ThemeReads>(READING);
	useEffect(() => {
		let live = true;
		let last = "";
		let generation = 0;
		const where = whereOf(key);
		const read = async () => {
			try {
				const offers = await served<Offers>(where, ["offers"]);
				if (!offers.reads.includes("themes") || !offers.reads.includes("theme"))
					return live && setReads(failedAs("the server offers none"));
				const listed = await served<{ name: string; place: ThemePlace }[]>(
					where,
					["themes"],
				);
				const files = await Promise.all(
					listed.map(async ({ name, place }) => ({
						name,
						place,
						css: await (await answered(where, ["theme", name])).text(),
					})),
				);
				const now = JSON.stringify(files);
				if (!live || now === last) return;
				last = now;
				setReads(
					readAs({
						generation: generation++,
						files: files.map(({ name, place, css }) => ({
							name,
							place,
							properties: propertiesOf(css),
						})),
					}),
				);
			} catch (error) {
				if (live)
					setReads((was) =>
						readOf(was) === undefined ? failedAs(lineOf(error)) : was,
					);
			}
		};
		read();
		addEventListener("focus", read);
		return () => {
			live = false;
			removeEventListener("focus", read);
		};
	}, [key]);
	return reads;
}

const loading = new WeakMap<HTMLLinkElement, Promise<void>>();

const linksOf = (layer: string): HTMLLinkElement[] => [
	...document.querySelectorAll<HTMLLinkElement>(`link[data-look="${layer}"]`),
];

function linked(layer: string, href: string | undefined): Promise<void> {
	const drawn = linksOf(layer);
	const newest = drawn.at(-1);
	if (href === undefined) {
		for (const link of drawn) link.remove();
		return Promise.resolve();
	}
	if (newest?.getAttribute("href") === href)
		return loading.get(newest) ?? Promise.resolve();
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = href;
	link.dataset.look = layer;
	const settled = new Promise<void>((done) => {
		const settle = () => {
			const now = linksOf(layer);
			if (now.at(-1) === link)
				for (const other of now) if (other !== link) other.remove();
			done();
		};
		link.addEventListener("load", settle, { once: true });
		link.addEventListener("error", settle, { once: true });
	});
	loading.set(link, settled);
	const chosen = linksOf("theme")[0];
	if (newest !== undefined) newest.after(link);
	else if (layer === "theme-base" && chosen !== undefined) chosen.before(link);
	else document.head.append(link);
	return settled;
}

function drawLinks(
	key: string,
	drawn: Drawn,
	generation: number,
): Promise<unknown> {
	const href = (file: ThemeFile | undefined) =>
		file && themeHref(key, file.name, generation);
	return Promise.all([
		linked("theme-base", href(drawn.base)),
		linked("theme", href(drawn.file)),
	]);
}

const reduced = (): boolean =>
	matchMedia("(prefers-reduced-motion: reduce)").matches;

function wiped(
	from: Element | null | undefined,
	change: () => Promise<unknown>,
) {
	if (reduced() || typeof document.startViewTransition !== "function") {
		change();
		return;
	}
	const html = document.documentElement;
	const r = from?.getBoundingClientRect();
	if (r === undefined) {
		html.style.removeProperty("--wipe-x");
		html.style.removeProperty("--wipe-y");
	} else {
		html.style.setProperty(
			"--wipe-x",
			`${((r.left + r.width / 2) / innerWidth) * 100}%`,
		);
		html.style.setProperty(
			"--wipe-y",
			`${((r.top + r.height / 2) / innerHeight) * 100}%`,
		);
	}
	html.classList.add("vt-wipe");
	document
		.startViewTransition(change)
		.finished.finally(() => html.classList.remove("vt-wipe"));
}

export type Look = {
	settings: Settings;
	scheme: Scheme;
	sidebar: SidebarDrawn;
	reads: ThemeReads;
	files: readonly ThemeFile[];
	themes: readonly Theme[];
	drawn: Drawn;
	ready: boolean;
	painted: number;
	set<K extends keyof Settings>(
		name: K,
		value: Settings[K],
		from?: Element | null,
	): void;
	turnMode(from?: Element | null): void;
};

const LookContext = createContext<Look | undefined>(undefined);

export function useLook(): Look {
	const look = useContext(LookContext);
	if (look === undefined) throw new Error("useLook outside LookProvider");
	return look;
}

function useMatched(query: string): boolean {
	const [matched, setMatched] = useState(false);
	useEffect(() => {
		const media = matchMedia(query);
		setMatched(media.matches);
		const follow = () => setMatched(media.matches);
		media.addEventListener("change", follow);
		return () => media.removeEventListener("change", follow);
	}, [query]);
	return matched;
}

export function LookProvider({
	project,
	children,
}: {
	project: string;
	children: ReactNode;
}) {
	const reads = useThemeReads(project);
	const [settings, setSettings] = useState<Settings>(storedSettings);
	const chosen = useRef(settings);
	const systemLight = useMatched("(prefers-color-scheme: light)");
	const wide = useMatched(WIDE);
	const [ready, setReady] = useState(false);
	const [painted, setPainted] = useState(0);

	const files = useMemo(() => readOf(reads)?.files ?? [], [reads]);
	const themes = useMemo(() => themesOf(files), [files]);
	const schemeOf = useCallback(
		(mode: Mode): Scheme =>
			mode === "light" || (mode === "system" && systemLight) ? "light" : "dark",
		[systemLight],
	);
	const scheme = schemeOf(settings.mode);
	const sidebar: SidebarDrawn =
		settings.sidebar !== "by width"
			? settings.sidebar
			: wide
				? "expanded"
				: "collapsed";
	const drawn = useMemo(
		() => drawnOf(themes, settings.theme, scheme),
		[themes, settings.theme, scheme],
	);
	const generation = readOf(reads)?.generation ?? 0;
	const settled = said(reads, {
		reading: () => false,
		failed: () => true,
		read: () => true,
	});

	useEffect(() => {
		if (!settled) return;
		drawLinks(project, drawn, generation).then(() => {
			setReady(true);
			setPainted((p) => p + 1);
		});
	}, [project, settled, drawn, generation]);

	const set = useCallback(
		<K extends keyof Settings>(
			name: K,
			value: Settings[K],
			from?: Element | null,
		) => {
			try {
				localStorage.setItem(STORED[name], value);
			} catch {}
			const next = { ...chosen.current, [name]: value };
			chosen.current = next;
			const change = () => {
				flushSync(() => setSettings(next));
				return drawLinks(
					project,
					drawnOf(themes, next.theme, schemeOf(next.mode)),
					generation,
				);
			};
			if (name === "mode" || name === "theme") wiped(from, change);
			else change();
		},
		[project, themes, schemeOf, generation],
	);
	const turnMode = useCallback(
		(from?: Element | null) =>
			set("mode", NEXT_MODE[chosen.current.mode], from),
		[set],
	);

	return (
		<LookContext.Provider
			value={{
				settings,
				scheme,
				sidebar,
				reads,
				files,
				themes,
				drawn,
				ready,
				painted,
				set,
				turnMode,
			}}
		>
			{children}
		</LookContext.Provider>
	);
}
