const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export const RULER_MOST = 24 * HOUR;

const KNEE = 10 * SECOND;
const LOG_MOST = Math.log1p(RULER_MOST / KNEE);

export const rulerAt = (ms: number): number =>
	Math.min(1, Math.log1p(Math.max(0, ms) / KNEE) / LOG_MOST);

export const RULER_TICKS: readonly (readonly [number, string])[] = [
	[0, "now"],
	[10 * SECOND, "10s"],
	[30 * SECOND, "30s"],
	[MINUTE, "1m"],
	[5 * MINUTE, "5m"],
	[15 * MINUTE, "15m"],
	[HOUR, "1h"],
	[4 * HOUR, "4h"],
	[RULER_MOST, "24h"],
];

export const BINS = 48;

export const BIN_EDGES: readonly number[] = Array.from(
	{ length: BINS + 1 },
	(_, i) =>
		i === BINS
			? RULER_MOST
			: Math.round(KNEE * Math.expm1((i / BINS) * LOG_MOST)),
);

export const DUE_SPANS = BIN_EDGES.length + 1;

export const dueBounds = (at: number): readonly number[] =>
	BIN_EDGES.map((edge) => at + edge);

export const spanOf = (left: number): number => {
	const after = BIN_EDGES.findIndex((edge) => left < edge);
	return after < 0 ? BINS : after - 1;
};

export const LABELLED_FIRST = 7;

export const LABELLED_SPANS: readonly (readonly [number, number])[] = [
	[MINUTE, 5 * MINUTE],
	[5 * MINUTE, 15 * MINUTE],
	[15 * MINUTE, HOUR],
	[HOUR, 4 * HOUR],
	[4 * HOUR, RULER_MOST],
];
