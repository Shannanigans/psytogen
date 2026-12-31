import { join } from "node:path";
import {
	THEME_DIRECTORIES,
	THEME_PLACES,
	type ThemePlace,
} from "@psytogen/observatory/model";

export type ThemeDirectories = Readonly<Record<ThemePlace, string>>;

export const THEME_FILE = /^[a-z0-9][a-z0-9-]*\.css$/;

export type ThemeFile = { place: ThemePlace; name: string; text: string };

export type Theme = { place: ThemePlace; name: string; css: string };

export function themeDirectories(
	root: string,
	home: string,
	psytogen: string,
): ThemeDirectories {
	return {
		project: join(root, THEME_DIRECTORIES.project),
		user: join(home, THEME_DIRECTORIES.user),
		psytogen,
	};
}

const FUNCTION =
	/^(?:calc|min|max|clamp|var|rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|(?:repeating-)?(?:linear|radial|conic)-gradient|cubic-bezier|steps|linear|drop-shadow)$/;

const TOKEN =
	/[ \t\r\n\f]+|#[0-9a-f]+(?![\w-])|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|[a-z]+)?|-{0,2}[a-z_][\w-]*\(?|"[^"\\<\p{Cc}]*"|'[^'\\<\p{Cc}]*'|[()+,/*-]/iuy;

const plain = (value: string): boolean => {
	let depth = 0;
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < value.length) {
		const token = TOKEN.exec(value)?.[0];
		if (token === undefined || (depth > 0 && /^["']/.test(token))) return false;
		if (token.endsWith("(")) {
			const name = token.slice(0, -1).toLowerCase();
			if (name !== "" && !FUNCTION.test(name)) return false;
			depth++;
		} else if (token === ")" && --depth < 0) return false;
	}
	return depth === 0;
};

export function themeCss(text: string, properties: readonly string[]): string {
	const known = new Set(properties);
	const kept = new Map<string, string>();
	const uncommented = text.replace(/\/\*[\s\S]*?(\*\/|$)/g, " ");
	for (const piece of uncommented.split(/[;{}]/)) {
		const colon = piece.indexOf(":");
		if (colon < 0) continue;
		const name = piece.slice(0, colon).trim();
		const value = piece
			.slice(colon + 1)
			.trim()
			.replace(/[ \t\r\n\f]+/g, " ");
		if (!known.has(name) || value === "" || !plain(value)) continue;
		kept.delete(name);
		kept.set(name, value);
	}
	const lines = [...kept].map(([name, value]) => `\t${name}: ${value};\n`);
	return `:root {\n${lines.join("")}}\n`;
}

export function themesOf(
	files: readonly ThemeFile[],
	properties: readonly string[],
): Theme[] {
	const found = new Map<string, Theme>();
	for (const place of THEME_PLACES) {
		for (const file of files) {
			if (file.place !== place || found.has(file.name)) continue;
			found.set(file.name, {
				place,
				name: file.name,
				css: themeCss(file.text, properties),
			});
		}
	}
	return [...found.values()].sort((a, b) =>
		a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
	);
}
