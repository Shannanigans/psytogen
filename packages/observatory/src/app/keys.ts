import {
	type Act,
	DIALOGS,
	type Dialog,
	FACES,
	KEYS,
	type Screen,
} from "../frame.js";
import { drawsAct, WRITTEN } from "./source.js";

export type Place = Screen | Dialog;

export type Bound = (typeof KEYS)[number];

const worded = (k: Bound): Bound =>
	WRITTEN && k.written !== undefined ? { ...k, ...k.written } : k;

export const held = (place: Place): Bound[] =>
	KEYS.filter(
		(k) =>
			(k.on === place ||
				(!DIALOGS.some((d) => d === place) && k.on === "everywhere")) &&
			drawsAct(k.act),
	).map(worded);

export const faces = (press: string): string[] =>
	press.split(" ").map((p) => FACES[p] ?? p);

const SHIFT = "shift+";

const ARROW = /^arrow/;

const DIGIT = /^[0-9]$/;

export function pressFaces(presses: readonly string[]): string[] {
	const shifted =
		presses.length > 0 && presses.every((p) => p.startsWith(SHIFT));
	const plain = shifted ? presses.map((p) => p.slice(SHIFT.length)) : presses;
	const arrows = plain.filter((p) => ARROW.test(p));
	const digits = plain.filter((p) => DIGIT.test(p));
	return [
		...(shifted ? ["⇧"] : []),
		...(arrows.length > 0 ? [arrows.flatMap(faces).join("")] : []),
		...(digits.length > 2 ? [`${digits[0]}–${digits.at(-1)}`] : digits),
		...plain.filter((p) => !ARROW.test(p) && !DIGIT.test(p)).flatMap(faces),
	];
}

export const keyOf = (act: Act): string =>
	KEYS.find((k) => k.act === act)?.press[0] ?? "";

export function titleOf(act: Act): string {
	const k = KEYS.find((each) => each.act === act);
	return k === undefined
		? ""
		: `${worded(k).help} · ${faces(k.press[0] ?? "").join(" ")}`;
}

export function keyName(e: KeyboardEvent): string {
	let k = e.key;
	if (k === " ") k = "space";
	else if (k.length > 1) k = k.toLowerCase();
	const shiftDigit = e.shiftKey && /^Digit[0-9]$/.test(e.code);
	if (shiftDigit) k = e.code.slice(5);
	const mods: string[] = [];
	if (e.metaKey || e.ctrlKey) mods.push("mod");
	if (e.altKey) mods.push("alt");
	if (e.shiftKey && (k.length > 1 || shiftDigit)) mods.push("shift");
	return [...mods, k].join("+");
}
