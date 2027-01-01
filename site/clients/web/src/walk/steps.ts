import type { Way } from "../hero/MapView.tsx";
import { CARDS, CONNECTORS } from "../hero/map.ts";
import text from "../printed/walk.json?raw";

interface Printed {
	readonly steps: readonly {
		readonly card: number;
		readonly file: string;
		readonly code: string;
	}[];
}

/** The section's id, and so its address on the home page. */
export const WALK = "walk";

export const STEPS = (JSON.parse(text) as Printed).steps;

export const WAY: Way = {
	cards: STEPS.map(({ card }) => card),
	connectors: STEPS.slice(1).map(({ card }, i) =>
		CONNECTORS.findIndex(
			({ from, to }) => from === STEPS[i]?.card && to === card,
		),
	),
};

/** The part of the map a narrow screen shows: this wide and high, around a step's card. */
const CROP = { w: 430, h: 330 };

const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

/** Where the whole map stands for a step's card to be in the middle of that part. */
export function cropOf(step: number): Readonly<Record<string, string>> {
	const card = CARDS[STEPS[step]?.card ?? 0];
	if (card === undefined) return {};
	const x = card.x + card.w / 2 - CROP.w / 2;
	const y = card.y + card.h / 2 - CROP.h / 2;
	return {
		"--crop-left": percent(-x / CROP.w),
		"--crop-top": percent(-Math.max(0, y) / CROP.h),
	};
}
