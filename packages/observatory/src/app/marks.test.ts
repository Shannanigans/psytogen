import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { jsx, jsxs } from "./marks.js";

const MARK = '<span class="direction">⟨U+202E⟩</span>';

test("a host element's text: each direction character its code point in the muted tone, a tspan in an SVG text, plain text where the element holds text alone, a said attribute marked, a component handed its text as it is", () => {
	expect(renderToStaticMarkup(jsx("div", { children: "pay \u202eevil" }))).toBe(
		`<div>pay ${MARK}evil</div>`,
	);
	expect(
		renderToStaticMarkup(
			jsx("svg", { children: jsx("text", { children: "a\u2066b\u2069" }) }),
		),
	).toBe(
		'<svg><text>a<tspan class="direction">⟨U+2066⟩</tspan>b<tspan class="direction">⟨U+2069⟩</tspan></text></svg>',
	);
	expect(
		renderToStaticMarkup(
			jsxs("p", { title: "x\u202ey", children: ["n\u202e", 2, "m"] }),
		),
	).toBe(`<p title="x⟨U+202E⟩y">n${MARK}2m</p>`);
	expect(renderToStaticMarkup(jsx("option", { children: "o\u200fk" }))).toBe(
		"<option>o⟨U+200F⟩k</option>",
	);
	const Length = ({ children }: { children: string }) =>
		jsx("i", { children: `${children.length} ${children}` });
	expect(renderToStaticMarkup(jsx(Length, { children: "a\u202eb" }))).toBe(
		`<i>3 a${MARK}b</i>`,
	);
	expect(renderToStaticMarkup(jsx("b", { children: "plain" }))).toBe(
		"<b>plain</b>",
	);
});

test("what the page sends back passes as it is: a link's href, an input's value, a data attribute, a key and a component's props", () => {
	const raw = "q\u202ex";
	const link = jsx(
		"a",
		{ href: `/map?card=${raw}`, "data-id": raw, children: raw },
		raw,
	);
	expect(link.key).toBe(raw);
	expect((link.props as { href: string }).href).toBe(`/map?card=${raw}`);
	expect((link.props as { "data-id": string })["data-id"]).toBe(raw);
	const input = jsx("input", { value: raw, defaultValue: raw, readOnly: true });
	expect(input.props).toEqual({
		value: raw,
		defaultValue: raw,
		readOnly: true,
	});
	const Card = (props: { id: string }) => jsx("b", { children: props.id });
	expect(jsx(Card, { id: raw }).props).toEqual({ id: raw });
});
