import type { FactRead, SpanRead } from "../reads.js";
import { factPlace, idEnds, isMessage } from "./instances.js";

export const NARROWEST = 0.012;

export const LABELLED = 0.07;

export const ROWS_MOST = 4;

export type BarCost = {
	readonly model: string;
	readonly credits: number | undefined;
	readonly input: number;
	readonly output: number;
	readonly cached: number;
};

export type Bar = {
	readonly seq: number;
	readonly name: string;
	readonly kind: "step" | "wait";
	readonly attempt: number;
	readonly left: number;
	readonly width: number;
	readonly row: number;
	readonly open: boolean;
	readonly cut: boolean;
	readonly error: string | undefined;
	readonly until: number | undefined;
	readonly cost: BarCost | undefined;
};

export type Tick = { readonly seq: number; readonly left: number };

export type Break = {
	readonly from: number;
	readonly to: number;
	readonly ms: number;
};

export type Timeline = {
	readonly from: string;
	readonly to: string;
	readonly bars: readonly Bar[];
	readonly rows: number;
	readonly ticks: readonly Tick[];
	readonly breaks: readonly Break[];
	readonly share: (at: number) => number;
};

export const GAP = 4_000;

export const SCALE_NOTE = `to scale to ${GAP / 1000}s, a longer gap broken`;

const drawn = (ms: number): number =>
	9 + (ms < GAP ? (ms / GAP) * 22 : 22 + 30 * Math.log(ms / GAP));

export function scaleOf(moments: readonly number[]): {
	readonly share: (at: number) => number;
	readonly breaks: readonly Break[];
} {
	const times = [...new Set(moments)].sort((a, b) => a - b);
	const reach = [0];
	for (let i = 1; i < times.length; i += 1)
		reach.push(
			(reach[i - 1] ?? 0) + drawn((times[i] ?? 0) - (times[i - 1] ?? 0)),
		);
	const whole = reach.at(-1) ?? 0;
	const share = (at: number): number => {
		const next = times.findIndex((t) => t > at);
		if (whole === 0 || next === 0) return 0;
		if (next < 0) return 1;
		const [a, b] = [times[next - 1] ?? 0, times[next] ?? 0];
		const [ra, rb] = [reach[next - 1] ?? 0, reach[next] ?? 0];
		return (ra + ((at - a) / (b - a)) * (rb - ra)) / whole;
	};
	const breaks = times.slice(1).flatMap((t, i) => {
		const ms = t - (times[i] ?? t);
		return ms > 2 * GAP
			? [
					{
						from: (reach[i] ?? 0) / whole,
						to: (reach[i + 1] ?? 0) / whole,
						ms,
					},
				]
			: [];
	});
	return { share, breaks };
}

const shortName = (span: SpanRead): string =>
	span.name.startsWith(`${span.kind} `)
		? span.name.slice(span.kind.length + 1)
		: span.name;

const ERROR = "psytogen.error";

const momentOf = (value: unknown): number | undefined => {
	const ms = typeof value === "string" ? Date.parse(value) : Number.NaN;
	return Number.isNaN(ms) ? undefined : ms;
};

type Piece = {
	readonly seq: number;
	readonly name: string;
	readonly kind: "step" | "wait";
	readonly attempt: number;
	readonly start: string;
	readonly end: string | undefined;
	readonly error: string | undefined;
	readonly until: number | undefined;
	readonly cost: BarCost | undefined;
};

const counted = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) ? value : 0;

const costOn = (span: SpanRead): BarCost | undefined => {
	const model = span.attributes["psytogen.model"];
	const credits = span.attributes["psytogen.credits"];
	return typeof model !== "string"
		? undefined
		: {
				model,
				credits: typeof credits === "number" ? credits : undefined,
				input: counted(span.attributes["psytogen.tokens.input"]),
				output: counted(span.attributes["psytogen.tokens.output"]),
				cached: counted(span.attributes["psytogen.tokens.cached"]),
			};
};

const attemptsOf = (span: SpanRead): readonly Piece[] => {
	if (span.kind === "flow") return [];
	const name = shortName(span);
	const tried = span.events
		.filter((e) => typeof e.attributes["psytogen.attempt"] === "number")
		.sort((a, b) => a.seq - b.seq);
	const pieces: Piece[] = [];
	let [seq, start] = [span.seq, span.start];
	for (const e of tried) {
		pieces.push({
			seq,
			name,
			kind: span.kind,
			attempt: pieces.length + 1,
			start,
			end: e.time,
			error: String(e.attributes[ERROR] ?? ""),
			until: undefined,
			cost: undefined,
		});
		[seq, start] = [e.seq, e.time];
	}
	return tried.length > 0 && span.status !== undefined
		? pieces
		: [
				...pieces,
				{
					seq,
					name,
					kind: span.kind,
					attempt: pieces.length + 1,
					start,
					end: span.end,
					error: span.status?.error,
					until: momentOf(span.attributes["psytogen.wait.until"]),
					cost: costOn(span),
				},
			];
};

export const failuresIn = (spans: readonly SpanRead[]): ReadonlySet<number> =>
	new Set(
		spans.flatMap((s) =>
			s.events.filter((e) => ERROR in e.attributes).map((e) => e.seq),
		),
	);

export function barsOf(
	spans: readonly SpanRead[],
	share: (at: number) => number,
	from: number,
): { readonly bars: readonly Bar[]; readonly rows: number } {
	const ends: number[] = [];
	const bars: Bar[] = [];
	for (const piece of [...spans]
		.sort((a, b) => a.seq - b.seq)
		.flatMap(attemptsOf)) {
		const start = Date.parse(piece.start);
		const left = Math.min(share(start), 1 - NARROWEST);
		const right = piece.end === undefined ? 1 : share(Date.parse(piece.end));
		const width = Math.max(NARROWEST, right - left);
		let row = ends.findIndex((reach) => reach <= left);
		if (row < 0 && ends.length < ROWS_MOST) {
			row = ends.length;
			ends.push(0);
		} else if (row < 0) {
			row = ends.indexOf(Math.min(...ends));
		}
		ends[row] = left + width;
		bars.push({
			seq: piece.seq,
			name: piece.name,
			kind: piece.kind,
			attempt: piece.attempt,
			left,
			width,
			row,
			open: piece.end === undefined,
			cut: start < from,
			error: piece.error,
			until: piece.until,
			cost: piece.cost,
		});
	}
	return { bars, rows: ends.length };
}

export function timelineOf(
	spans: readonly SpanRead[],
	facts: readonly FactRead[],
	until?: string,
	others: readonly FactRead[] = [],
): Timeline | undefined {
	const first = facts[0];
	const last = facts.at(-1);
	if (first === undefined || last === undefined) return undefined;
	const from = Date.parse(first.recordedAt);
	const to =
		until !== undefined && Date.parse(until) > Date.parse(last.recordedAt)
			? until
			: last.recordedAt;
	const end = Date.parse(to);
	const { share, breaks } = scaleOf([
		...[...facts, ...others]
			.map((f) => Date.parse(f.recordedAt))
			.filter((at) => at >= from && at <= end),
		end,
	]);
	const { bars, rows } = barsOf(spans, share, from);
	return {
		from: first.recordedAt,
		to,
		bars,
		rows,
		ticks: facts.map((f) => ({
			seq: f.seq,
			left: share(Date.parse(f.recordedAt)),
		})),
		breaks,
		share,
	};
}

export const barOf = (
	bars: readonly Bar[],
	fact: Pick<FactRead, "seq" | "kind" | "payload"> | undefined,
): number | undefined => {
	const place = fact === undefined ? undefined : factPlace(fact);
	return place === undefined || fact === undefined
		? undefined
		: bars
				.filter(
					(b) =>
						b.name === place.name &&
						(b.kind === "wait") === place.wait &&
						b.seq <= fact.seq,
				)
				.at(-1)?.seq;
};

export function stepFrom(
	spans: readonly SpanRead[],
	seq: number,
	by: 1 | -1,
): number | undefined {
	const starts = spans
		.filter((s) => s.kind !== "flow")
		.map((s) => s.seq)
		.sort((a, b) => a - b);
	return by === 1
		? starts.find((s) => s > seq)
		: starts.filter((s) => s < seq).at(-1);
}

export type Arrival = {
	readonly seq: number;
	readonly left: number;
	readonly from: string | undefined;
	readonly name: string | undefined;
	readonly row: number;
	readonly end: boolean;
};

export function arrivalsOf(
	line: Timeline,
	messages: readonly FactRead[],
): readonly Arrival[] {
	const [from, to] = [Date.parse(line.from), Date.parse(line.to)];
	return messages
		.filter(isMessage)
		.sort((a, b) => a.seq - b.seq)
		.flatMap((m) => {
			const at = Date.parse(m.recordedAt);
			const left = line.share(at);
			return at < from || at > to
				? []
				: [
						{
							seq: m.seq,
							left,
							from:
								typeof m.payload.from === "string" ? m.payload.from : undefined,
							name:
								typeof m.payload.name === "string" ? m.payload.name : undefined,
							end: left + 3 * LABELLED > 1,
						},
					];
		})
		.map((arrival, at) => ({ ...arrival, row: at % 2 }));
}

export const wiresOf = (
	facts: readonly FactRead[],
	arrivals: readonly Arrival[],
): readonly { readonly message: number; readonly fact: number }[] =>
	facts.flatMap((f) =>
		arrivals.some((a) => a.seq === f.payload.signal)
			? [{ message: Number(f.payload.signal), fact: f.seq }]
			: [],
	);

export type Listed = {
	readonly fact: FactRead;
	readonly key: string;
	readonly own: boolean;
	readonly where: string;
};

export const factKey = (fact: Pick<FactRead, "entityId" | "seq">): string =>
	`${fact.seq}:${fact.entityId}`;

export const listedOf = (
	facts: readonly FactRead[],
	id: string,
): readonly Listed[] =>
	facts.map((fact) => {
		const own = fact.entityId === id;
		return {
			fact,
			key: factKey(fact),
			own,
			where: own ? "journal" : idEnds(fact.entityId).tail,
		};
	});

export const actWords = (
	act: Pick<FactRead, "seq" | "payload" | "erased">,
	end: number | undefined,
): {
	readonly did: "resumed" | "ended";
	readonly by: string | undefined;
	readonly why: string | undefined;
} => {
	const ended = act.seq === end;
	return {
		did: ended ? "ended" : "resumed",
		by: typeof act.payload.by === "string" ? act.payload.by : undefined,
		why: ended
			? [act.payload.reason, act.erased?.words]
					.filter((part) => typeof part === "string" && part !== "")
					.join(" · ") || undefined
			: undefined,
	};
};
