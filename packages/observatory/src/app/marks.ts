// vite.config.ts resolves the page's react/jsx-runtime to this file, so that every string a host
// element draws shows a direction character as its code point; a component's props pass as they are.
import { DIRECTION, directionMark, markedText } from "@psytogen/mapper/text";
import type { ElementType, Key, ReactElement, ReactNode } from "react";
import { jsx as drawn, jsxs as drawnAll, Fragment } from "react/jsx-runtime";

export { Fragment };

const PARTS = new RegExp(`(${DIRECTION.source})`, "u");

const SVG_TEXT = new Set(["text", "tspan", "textPath"]);

const TEXT_ALONE = new Set(["title", "option", "textarea", "style", "script"]);

const SAID = ["title", "aria-label", "placeholder", "alt"];

const marked = (text: string, within: string, at: number): ReactNode[] =>
	text
		.split(PARTS)
		.map((part, n) =>
			n % 2 === 0
				? part
				: drawn(
						SVG_TEXT.has(within) ? "tspan" : "span",
						{ className: "direction", children: directionMark(part) },
						`${at}.${n}`,
					),
		)
		.filter((part) => part !== "");

type Props = Record<string, unknown>;

function shown(type: ElementType, props: Props): Props | undefined {
	if (typeof type !== "string") return undefined;
	let changed: Props | undefined;
	for (const name of SAID) {
		const value = props[name];
		if (typeof value === "string" && DIRECTION.test(value))
			changed = { ...(changed ?? props), [name]: markedText(value) };
	}
	const { children } = props;
	const list = Array.isArray(children) ? children : [children];
	if (!list.some((c) => typeof c === "string" && DIRECTION.test(c)))
		return changed;
	const drawnChildren = TEXT_ALONE.has(type)
		? list.map((c) => (typeof c === "string" ? markedText(c) : c))
		: list.flatMap((c, at) =>
				typeof c === "string" && DIRECTION.test(c) ? marked(c, type, at) : [c],
			);
	return { ...(changed ?? props), children: drawnChildren };
}

export function jsx(type: ElementType, props: Props, key?: Key): ReactElement {
	const changed = shown(type, props);
	if (changed === undefined) return drawn(type, props, key);
	return Array.isArray(changed.children)
		? drawnAll(type, changed, key)
		: drawn(type, changed, key);
}

export function jsxs(type: ElementType, props: Props, key?: Key): ReactElement {
	return drawnAll(type, shown(type, props) ?? props, key);
}
