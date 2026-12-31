import { isDeepStrictEqual } from "node:util";
import type { Outline } from "@psytogen/mapper";
import { cut, listed } from "./text.js";

type FlowOutline = Outline["flows"][string];

export type OutlineChange = {
	readonly gone: readonly string[];
	readonly added: readonly string[];
};

const onlyIn = (
	lines: readonly string[],
	other: readonly string[],
): string[] => {
	const left = other.map((line) => line.trim());
	return lines.flatMap((line) => {
		const at = left.indexOf(line.trim());
		if (at < 0) return [line.trim()];
		left.splice(at, 1);
		return [];
	});
};

export const outlineChange = (
	was: FlowOutline,
	is: FlowOutline,
): OutlineChange | undefined =>
	isDeepStrictEqual(was.lines, is.lines)
		? undefined
		: { gone: onlyIn(was.lines, is.lines), added: onlyIn(is.lines, was.lines) };

export const changeWords = ({ gone, added }: OutlineChange): string =>
	gone.length + added.length === 0
		? "the same steps, in another order or under another condition"
		: [
				...(gone.length === 0 ? [] : [`no longer: ${listed(gone.map(cut))}`]),
				...(added.length === 0 ? [] : [`new: ${listed(added.map(cut))}`]),
			].join(" · ");
