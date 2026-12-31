import type { Box, Placement } from "../layout.js";

export type View = { readonly w: number; readonly h: number };

export type Camera = {
	readonly x: number;
	readonly y: number;
	readonly k: number;
};

export const FAR = 0.34;

const NEAREST = 2.2;

const BELOW_FIT = 8;

export const STEP = 1.3;

const PAN = 0.4;

const clamp = (n: number, lo: number, hi: number) =>
	Math.max(lo, Math.min(hi, n));

export const TOOLS = 44;

export function fit(bounds: Box, view: View, pad = 16, top = 0): Camera {
	const k = Math.min(
		4,
		Math.max(1, view.w - 2 * pad) / Math.max(1, bounds.w),
		Math.max(1, view.h - top - 2 * pad) / Math.max(1, bounds.h),
	);
	return {
		x: bounds.x + bounds.w / 2,
		y: bounds.y + bounds.h / 2 - top / (2 * k),
		k,
	};
}

export const LEGIBLE = 6 / 11;

const ascending = (ns: readonly number[]) =>
	[...new Set(ns)].sort((a, b) => a - b);

const meets = (b: Box, x0: number, x1: number, y0: number, y1: number) =>
	b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0;

export function opening(
	bounds: Box,
	view: View,
	cards: readonly Box[],
	drawn: readonly Box[] = cards,
	pad = 16,
): Camera {
	const whole = fit(bounds, view, pad, TOOLS);
	if (whole.k >= LEGIBLE) return whole;
	const k = LEGIBLE;
	const [w, h, above, side] = [
		(view.w - 2 * pad) / k,
		(view.h - TOOLS - 2 * pad) / k,
		(TOOLS + pad) / k,
		pad / k,
	];
	const across = bounds.w <= w;
	let part = { x: bounds.x, y: bounds.y, held: -1 };
	for (const y of ascending(drawn.map((b) => b.y))) {
		const inside = cards.filter((c) => c.y >= y && c.y + c.h <= y + h);
		if (inside.length <= part.held) continue;
		const bottom = y - above + view.h / k;
		const pane = drawn.filter((b) => b.y < bottom && b.y + b.h > y - above);
		for (const x of across ? [bounds.x] : ascending(pane.map((b) => b.x))) {
			const [left, right] = across
				? [-Infinity, Infinity]
				: [x - side, x - side + view.w / k];
			const cut = pane.some(
				(b) =>
					meets(b, left, right, y - above, y) ||
					meets(b, left, x, y - above, bottom),
			);
			if (cut) continue;
			const held = inside.filter((c) => c.x >= x && c.x + c.w <= x + w).length;
			if (held > part.held) part = { x, y, held };
		}
	}
	return {
		x: across ? bounds.x + bounds.w / 2 : part.x - side + view.w / (2 * k),
		y: part.y - above + view.h / (2 * k),
		k,
	};
}

export const openingOf = (placement: Placement, view: View): Camera =>
	opening(
		placement.bounds,
		view,
		placement.cards.map((c) => c.box),
		[...placement.cards, ...placement.groups, ...placement.titles].map(
			(d) => d.box,
		),
	);

export function framedLegibly(
	box: Box,
	view: View,
	cards: readonly Box[],
	most: number,
): Camera {
	const whole = framed(box, view, { most });
	return whole.k >= LEGIBLE ? whole : opening(box, view, cards);
}

export function clearOf(
	view: View,
	left: number,
	place: (clear: View) => Camera,
): Camera {
	if (left <= 0 || left >= view.w) return place(view);
	const camera = place({ w: view.w - left, h: view.h });
	return { ...camera, x: camera.x - left / (2 * camera.k) };
}

export function zoomLimits(
	bounds: Box,
	view: View,
): { least: number; most: number } {
	const whole = fit(bounds, view).k;
	return { least: whole / BELOW_FIT, most: Math.max(NEAREST, whole) };
}

export function within(camera: Camera, bounds: Box, view: View): Camera {
	const { least, most } = zoomLimits(bounds, view);
	return {
		k: clamp(camera.k, least, most),
		x: clamp(camera.x, bounds.x, bounds.x + bounds.w),
		y: clamp(camera.y, bounds.y, bounds.y + bounds.h),
	};
}

export const panned = (
	camera: Camera,
	[dx, dy]: readonly [number, number],
	bounds: Box,
	view: View,
): Camera =>
	within(
		{
			...camera,
			x: camera.x + (dx * view.w * PAN) / camera.k,
			y: camera.y + (dy * view.h * PAN) / camera.k,
		},
		bounds,
		view,
	);

export const resized = (
	camera: Camera,
	bounds: Box,
	from: View,
	to: View,
): Camera =>
	within(
		{ ...camera, k: (camera.k * fit(bounds, to).k) / fit(bounds, from).k },
		bounds,
		to,
	);

export const mapPoint = (
	camera: Camera,
	view: View,
	at: readonly [number, number],
): [number, number] => [
	(at[0] - view.w / 2) / camera.k + camera.x,
	(at[1] - view.h / 2) / camera.k + camera.y,
];

export const panePoint = (
	camera: Camera,
	view: View,
	p: readonly [number, number],
): [number, number] => [
	(p[0] - camera.x) * camera.k + view.w / 2,
	(p[1] - camera.y) * camera.k + view.h / 2,
];

export function zoomed(
	camera: Camera,
	factor: number,
	at: readonly [number, number],
	bounds: Box,
	view: View,
): Camera {
	const { least, most } = zoomLimits(bounds, view);
	const k = clamp(camera.k * factor, least, most);
	const [mx, my] = mapPoint(camera, view, at);
	return within(
		{
			k,
			x: mx - (mx - camera.x) * (camera.k / k),
			y: my - (my - camera.y) * (camera.k / k),
		},
		bounds,
		view,
	);
}

export function framed(
	box: Box,
	view: View,
	{ pad = 40, top = TOOLS, most = 1.25 } = {},
): Camera {
	const k = Math.min(
		most,
		(view.w - 2 * pad) / Math.max(1, box.w),
		(view.h - 2 * pad - top) / Math.max(1, box.h),
	);
	return {
		x: box.x + box.w / 2,
		y: box.y + box.h / 2 - top / (2 * k),
		k,
	};
}

export function around(boxes: readonly Box[], margin = 12): Box | undefined {
	if (boxes.length === 0) return undefined;
	const x0 = Math.min(...boxes.map((b) => b.x)) - margin;
	const y0 = Math.min(...boxes.map((b) => b.y)) - margin;
	const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + margin;
	const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + margin;
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const between = (from: Camera, to: Camera, t: number): Camera => ({
	x: from.x + (to.x - from.x) * t,
	y: from.y + (to.y - from.y) * t,
	k: from.k * (to.k / from.k) ** t,
});

export const transformOf = (camera: Camera, view: View): string =>
	`translate(${(view.w / 2).toFixed(1)} ${(view.h / 2).toFixed(1)}) scale(${camera.k.toFixed(4)}) translate(${(-camera.x).toFixed(1)} ${(-camera.y).toFixed(1)})`;
