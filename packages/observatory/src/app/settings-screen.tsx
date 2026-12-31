import { useRef, useState } from "react";
import { CONNECTORS, THEME_PROPERTIES } from "../frame.js";
import { EDITORS } from "./editor.js";
import { useActs } from "./frame.js";
import { faces, keyOf } from "./keys.js";
import { type Look, MODES, useLook } from "./look.js";
import { DRAWS_MACHINE } from "./source.js";
import {
	DEFAULT_THEME,
	fileShown,
	PLACES,
	placeOf,
	type Scheme,
	SWATCH,
	type Theme,
	type ThemeFile,
} from "./themes.js";

export function SettingsScreen() {
	const look = useLook();
	const [moved, setMoved] = useState<number | undefined>(undefined);
	const rows = useRef<(HTMLButtonElement | null)[]>([]);
	const at =
		moved ??
		Math.max(
			0,
			look.themes.findIndex((t) => t.id === look.drawn.theme),
		);
	const choose = (k: number) => {
		const theme = look.themes[k];
		if (theme !== undefined) look.set("theme", theme.id, rows.current[k]);
	};
	useActs({
		"theme-up": () => setMoved(Math.max(0, at - 1)),
		"theme-down": () =>
			setMoved(Math.max(0, Math.min(look.themes.length - 1, at + 1))),
		choose: () => choose(at),
	});
	return (
		<Appearance
			look={look}
			at={at}
			rows={rows.current}
			pick={(k) => {
				setMoved(k);
				choose(k);
			}}
		/>
	);
}

export function Appearance({
	look,
	at,
	rows,
	pick,
}: {
	look: Look;
	at: number;
	rows: (HTMLButtonElement | null)[];
	pick: (k: number) => void;
}) {
	const a = look.themes.find((t) => t.id === DEFAULT_THEME);
	const aSide = (scheme: Scheme) => `${a?.name ?? ""} · ${scheme}`;
	const listed = look.files;
	const mode = MODES.find((m) => m.mode === look.settings.mode);

	const fileCell = (file: ThemeFile | undefined, scheme: Scheme) =>
		file === undefined ? (
			<span className="two">
				<span className="lowv">no {scheme} file</span>
				<small>
					{aSide(scheme)} is used for {scheme}
				</small>
			</span>
		) : (
			<span className="two">
				<span>{fileShown(file)}</span>
				<small>
					sets {file.properties.size} of {THEME_PROPERTIES.length}
					{file.properties.size < THEME_PROPERTIES.length &&
						`, the rest from ${aSide(scheme)}`}
				</small>
			</span>
		);

	const swatch = (file: ThemeFile | undefined, scheme: Scheme) => {
		const value = (name: string) =>
			file?.properties.get(name) ?? a?.[scheme]?.properties.get(name);
		const [ground = ""] = SWATCH;
		const under = value(ground);
		return (
			<span className="swatch" style={{ background: under }}>
				{SWATCH.map((name) => (
					<i key={name} style={{ background: value(name) }} />
				))}
			</span>
		);
	};

	const themeRow = (t: Theme, k: number) => (
		<button
			key={t.id}
			type="button"
			className={k === at ? "pick theme-row sel" : "pick theme-row"}
			ref={(el) => {
				rows[k] = el;
			}}
			onClick={() => pick(k)}
		>
			<span className="on">{look.drawn.theme === t.id ? "●" : ""}</span>
			<span className="two">
				<span className="v">{t.name}</span>
				<small>{t.about}</small>
			</span>
			<span>{placeOf(t.place).from}</span>
			{fileCell(t.dark, "dark")}
			{fileCell(t.light, "light")}
			<span className="swatches">
				{swatch(t.dark ?? a?.dark, "dark")}
				{swatch(t.light ?? a?.light, "light")}
			</span>
		</button>
	);

	return (
		<main className="screen settings-screen">
			<nav className="pane set-nav" aria-label="settings">
				<div className="pane-head">
					<h1 className="title">Settings</h1>
				</div>
				<div className="pane-body">
					<a className="lnk sel" href="#appearance">
						Appearance
					</a>
					{DRAWS_MACHINE && (
						<a className="lnk" href="#editor">
							Editor
						</a>
					)}
				</div>
			</nav>
			<section className="pane focused" id="appearance" aria-label="appearance">
				<div className="pane-head">
					<h2 className="title">Appearance</h2>
					<span className="meta">kept for you, not in the project</span>
				</div>
				<div className="pane-body">
					<div className="sect">
						<div className="label">
							Theme<span className="cnt">{look.themes.length} found</span>
						</div>
						<div className="note-line">
							A theme is a name with a dark file and a light file. The top bar's
							theme button picks which of the two is drawn.
						</div>
						<div className="pick theme-row head-row">
							<span />
							<span className="label">theme</span>
							<span className="label">from</span>
							<span className="label">dark file</span>
							<span className="label">light file</span>
							<span className="label">dark · light</span>
						</div>
						{look.themes.map(themeRow)}
					</div>
					<div className="sect">
						<div className="label">Light or dark</div>
						<div className="note-line">
							The button at the top bar's right end, on every screen, or{" "}
							<kbd>{faces(keyOf("mode")).join(" ")}</kbd> turns{" "}
							{MODES.map((m, i) => (
								<span key={m.mode}>
									{i === 0 ? "" : i === MODES.length - 1 ? ", then " : ", "}
									<span className="v">{m.name}</span>
								</span>
							))}
							, which follows the computer's light or dark setting. Now:{" "}
							<span className="v">
								{mode?.mode === "system"
									? `the system's, so ${look.scheme}`
									: mode?.mode}
							</span>
							{look.drawn.file !== undefined && (
								<>
									, drawn with{" "}
									<span className="v">{fileShown(look.drawn.file)}</span>
								</>
							)}
							.
						</div>
					</div>
					<div className="sect">
						<div className="label">
							Where theme files are picked up
							<span className="cnt">read in this order</span>
						</div>
						<div className="row head dir-row">
							<span>from</span>
							<span>directory</span>
							<span className="num">files found</span>
						</div>
						{PLACES.map((p) => {
							const found = listed.filter((f) => f.place === p.place).length;
							return (
								<div className="row dir-row" key={p.place}>
									<span className="dimv">{p.from}</span>
									<span className="v">{p.path}</span>
									<span className={found > 0 ? "num" : "num lowv"}>
										{found > 0 ? found : "none"}
									</span>
								</div>
							);
						})}
						<div className="note-line">
							A file named <span className="v">&lt;name&gt;-dark.css</span> and
							one named <span className="v">&lt;name&gt;-light.css</span> make
							the theme <span className="v">&lt;name&gt;</span>. A theme with
							one of the two uses A's file for the other; one named{" "}
							<span className="v">&lt;name&gt;.css</span> alone is drawn both
							dark and light. A file sets the observatory's named properties
							(colours, corners, blur, fonts, motion) and nothing else; a
							property it leaves unset is A's. The project's directory is
							committed with the project, so a team shares it.
						</div>
					</div>
					<div className="sect">
						<div className="label">
							Connectors
							<span className="cnt">
								the lines on the map and between projects
							</span>
						</div>
						{CONNECTORS.styles.map((c) => (
							<button
								key={c.style}
								type="button"
								className="row dir-row con-row"
								onClick={() => look.set("connectors", c.style)}
							>
								<span className="v">
									{look.settings.connectors === c.style ? "●" : "○"} {c.name}
								</span>
								<span className="dimv">{c.what}</span>
								<span />
							</button>
						))}
					</div>
					{DRAWS_MACHINE && (
						<div className="sect" id="editor">
							<div className="label">
								Editor
								<span className="cnt">where a file the page names opens</span>
							</div>
							{EDITORS.map((e) => (
								<button
									key={e.editor}
									type="button"
									className="row dir-row con-row"
									aria-pressed={look.settings.editor === e.editor}
									onClick={() => look.set("editor", e.editor)}
								>
									<span className="v">
										{look.settings.editor === e.editor ? "●" : "○"} {e.name}
									</span>
									<span className="dimv">
										{e.scheme === undefined
											? "copy the file's path from the root"
											: `the browser hands ${e.name} a link to the file, at its line`}
									</span>
									<span />
								</button>
							))}
							<div className="note-line">
								<kbd>{faces(keyOf("open-file")).join(" ")}</kbd> on the Map
								opens the selected card's file, and on Evals the eval's
								committed result. The server opens nothing.
							</div>
						</div>
					)}
				</div>
			</section>
		</main>
	);
}
