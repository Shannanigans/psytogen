import { useSyncExternalStore } from "react";
import { still } from "./motion.ts";
import { THEME_COLOURS, type Theme } from "./tokens.ts";

export const CHOICES = [
	{ value: "day", name: "Day" },
	{ value: "night", name: "Night" },
	{ value: "system", name: "System" },
] as const;

export type Choice = (typeof CHOICES)[number]["value"];

export const KEY = "theme";
const LIGHT = "(prefers-color-scheme: light)";

const BAR = "chosen-colour";

/** A browser colours its own bars by the first `theme-color` that matches: the chosen theme's stands ahead of the system's pair. */
function colourBars(theme: Theme | undefined): void {
	document.getElementById(BAR)?.remove();
	if (theme === undefined) return;
	const meta = document.createElement("meta");
	meta.id = BAR;
	meta.name = "theme-color";
	meta.content = THEME_COLOURS[theme];
	document.head.prepend(meta);
}

/** The same text on every page: the server's policy names its digest. With no theme on the root, the stylesheet follows the system. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(KEY)});var n=/^(day|light|daylight)$/.test(t)?"day":/^(night|dark|blue)$/.test(t)?"night":"";if(n){document.documentElement.dataset.theme=n;document.head.insertAdjacentHTML("afterbegin","<meta id=${BAR} name=theme-color content="+${JSON.stringify(THEME_COLOURS)}[n]+">")}}catch(e){}`;

const told = new Set<() => void>();

function chosen(): Choice {
	const { theme } = document.documentElement.dataset;
	return theme === "day" || theme === "night" ? theme : "system";
}

export function choose(choice: Choice): void {
	if (choice === chosen()) return;
	const set = () => {
		const { dataset } = document.documentElement;
		if (choice === "system") delete dataset.theme;
		else dataset.theme = choice;
		colourBars(choice === "system" ? undefined : choice);
		for (const tell of told) tell();
	};
	try {
		localStorage.setItem(KEY, choice);
	} catch {
		// Storage refused: the choice holds until the page is left.
	}
	if (still() || !("startViewTransition" in document)) set();
	else document.startViewTransition(set);
}

export function chooseNext(): void {
	const at = CHOICES.findIndex(({ value }) => value === chosen());
	choose((CHOICES[at + 1] ?? CHOICES[0]).value);
}

const watch = (tell: () => void) => {
	const system = matchMedia(LIGHT);
	told.add(tell);
	system.addEventListener("change", tell);
	return () => {
		told.delete(tell);
		system.removeEventListener("change", tell);
	};
};

function said(): string {
	const choice = chosen();
	return choice === "system"
		? `Theme: system (currently ${matchMedia(LIGHT).matches ? "day" : "night"})`
		: `Theme: ${choice}`;
}

/** Which theme is in force is unknown until the page runs: every icon is rendered, and the stylesheet shows the one in force. */
export function ThemeChoice() {
	const name = useSyncExternalStore(watch, said, () => "Theme");
	return (
		<button
			type="button"
			className="mode"
			aria-label={name}
			title={`${name} · n`}
			onClick={chooseNext}
		>
			<svg className="day" viewBox="0 0 16 16" aria-hidden="true">
				<circle cx={8} cy={8} r={3} />
				<path d="M8 1V3M8 13V15M1 8H3M13 8H15M3.05 3.05L4.46 4.46M11.54 11.54L12.95 12.95M3.05 12.95L4.46 11.54M11.54 4.46L12.95 3.05" />
			</svg>
			<svg className="night" viewBox="0 0 16 16" aria-hidden="true">
				<path d="M6.93 2.1A6 6 0 1 0 13.9 9.07A5 5 0 0 1 6.93 2.1Z" />
			</svg>
			<svg className="system" viewBox="0 0 16 16" aria-hidden="true">
				<circle cx={6} cy={6} r={4.75} />
				<path className="solid" d="M6 1.25A4.75 4.75 0 0 0 6 10.75Z" />
				<path d="M10 15.25L12.75 8.75L15.5 15.25M11.05 12.75H14.45" />
			</svg>
		</button>
	);
}
