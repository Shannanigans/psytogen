import { THEME_DIRECTORIES, THEME_PLACES, type ThemePlace } from "../frame.js";

const SHOWN: Readonly<Record<ThemePlace, { from: string; path: string }>> = {
	project: { from: "this project", path: `${THEME_DIRECTORIES.project}/` },
	user: { from: "you", path: `~/${THEME_DIRECTORIES.user}/` },
	psytogen: { from: "Psytogen", path: "themes shipped with Psytogen" },
};

export const placeOf = (place: ThemePlace) => ({ place, ...SHOWN[place] });

export const PLACES = THEME_PLACES.toReversed().map(placeOf);

export type ThemeFile = {
	name: string;
	place: ThemePlace;
	properties: ReadonlyMap<string, string>;
};

export type Theme = {
	id: string;
	name: string;
	about: string;
	place: ThemePlace;
	dark: ThemeFile | undefined;
	light: ThemeFile | undefined;
};

export const DEFAULT_THEME = "a";

export const SCHEMES = ["dark", "light"] as const;

export type Scheme = (typeof SCHEMES)[number];

export const SWATCH = [
	"--ground",
	"--raised",
	"--text",
	"--accent",
	"--red",
	"--blue",
] as const;

export function propertiesOf(css: string): ReadonlyMap<string, string> {
	return new Map(
		[...css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]*);/g)].map(
			([, name = "", value = ""]) => [name, value.replace(/\s+/g, " ").trim()],
		),
	);
}

const SIDE = /^(.+)-(dark|light)\.css$/;

const idOf = (name: string): string =>
	SIDE.exec(name)?.[1] ?? name.replace(/\.css$/, "");

const unquoted = (value: string | undefined): string =>
	value === undefined ? "" : value.replace(/^"(.*)"$/, "$1");

export function themesOf(files: readonly ThemeFile[]): Theme[] {
	const named = new Map(files.map((file) => [file.name, file]));
	const ids = [...new Set(files.map((file) => idOf(file.name)))];
	return ids
		.map((id): Theme => {
			const single = named.get(`${id}.css`);
			const dark = named.get(`${id}-dark.css`) ?? single;
			const light = named.get(`${id}-light.css`) ?? single;
			const first = dark ?? light;
			return {
				id,
				name: id.charAt(0).toUpperCase() + id.slice(1),
				about: unquoted(
					dark?.properties.get("--theme-about") ??
						light?.properties.get("--theme-about"),
				),
				place: first?.place ?? "psytogen",
				dark,
				light,
			};
		})
		.sort(
			(a, b) =>
				PLACES.findIndex((p) => p.place === a.place) -
					PLACES.findIndex((p) => p.place === b.place) ||
				(a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
		);
}

export const fileShown = (file: ThemeFile): string =>
	file.place === "psytogen"
		? file.name
		: `${placeOf(file.place).path}${file.name}`;

export type Drawn = {
	theme: string;
	base: ThemeFile | undefined;
	file: ThemeFile | undefined;
};

export function drawnOf(
	themes: readonly Theme[],
	chosen: string,
	scheme: Scheme,
): Drawn {
	const base = themes.find((t) => t.id === DEFAULT_THEME)?.[scheme];
	const theme = themes.find((t) => t.id === chosen);
	return {
		theme: theme?.id ?? DEFAULT_THEME,
		base,
		file: theme?.[scheme] ?? base,
	};
}
