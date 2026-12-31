import {
	AGENT_TYPE_ACCESS,
	compareText,
	dependencyName,
	describeStep,
	everyStep,
	type FieldMarks,
	type Flow,
	type FlowInput,
	fieldMarkWords,
	inputWords,
	isAgentType,
	isGate,
	type Manifest,
	MIGRATION_WORDS,
	marksWords,
	RENEW_WAIT,
	REQUEST_WAIT,
	type Step,
	type StepKind,
	type WaitAnswer,
	type Whose,
	whoseWords,
} from "@psytogen/mapper";
import {
	type DiagramLabel,
	type DiagramNode,
	EDGE_KINDS,
	type EdgeKind,
	type FlowDiagram,
	type FlowRow,
	HELD_ANYWHERE,
	HELD_BY,
	type NodeKind,
} from "./diagram.js";
import { type Box, type Point, tenth } from "./layout.js";
import { connectorPath } from "./route.js";

const FROM_STEP = {
	caller: "code",
	read: "code",
	write: "code",
	gateway: "code",
	rule: "code",
	service: "code",
	spend: "code",
	refuse: "refused",
	branch: "branch",
	each: "loop",
	call: "code",
	answer: "end",
	unread: "code",
	step: "step",
	inline: "code",
	timer: "wait",
	wait: "wait",
	guard: "guard",
	ask: "ask",
	value: "code",
	continue: "code",
	deliver: "code",
	message: "code",
} as const satisfies Record<StepKind, NodeKind | "loop">;

const ANSWERED_BY: Readonly<Record<string, string>> = {
	starter: "the starter",
	flow: "a child flow's report",
};

const whoAnswers = (answer: WaitAnswer): string =>
	ANSWERED_BY[answer] ?? answer;

const answeredBy = (answer: WaitAnswer): string =>
	`answered by ${whoAnswers(answer)}`;

const TIMER = "a timer";

const LOOP_ANSWERED_BY: Readonly<Record<string, string>> = {
	[REQUEST_WAIT]: "anyone its tool's rule names",
	[RENEW_WAIT]: "the end of a person's streams, for an always-on agent",
};

function drawnSteps(
	steps: readonly Step[],
	at = "",
): { readonly step: Step; readonly at: string }[] {
	return steps.flatMap((step, i) => {
		const here = at === "" ? String(i) : `${at}.${i}`;
		return [
			{ step, at: here },
			...(step.kind === "branch"
				? [
						...drawnSteps(step.steps, `${here}.then`),
						...drawnSteps(step.else ?? [], `${here}.else`),
					]
				: step.kind === "each"
					? drawnSteps(step.steps, `${here}.each`)
					: []),
		];
	});
}

export const startsOf = (flow: {
	readonly name: string;
	readonly starts?: readonly string[] | undefined;
}) => ({
	starts: (flow.starts ?? []).filter((s) => s !== flow.name),
	continues: (flow.starts ?? []).includes(flow.name),
});

type OfferedService = { readonly name: string; readonly admits?: string };

export const servicesOf = (
	manifest: Pick<Manifest, "modules">,
): ((offer: string) => OfferedService | undefined) => {
	const by = new Map(
		manifest.modules.flatMap((m) =>
			(m.services ?? []).map((v): readonly [string, OfferedService] => [
				`${v.module}.${v.name}`,
				v,
			]),
		),
	);
	return (offer) => by.get(offer);
};

const inputOf = (
	input: FlowInput,
	marks: FieldMarks | undefined,
): NonNullable<FlowRow["input"]> =>
	typeof input === "string" || Object.keys(input).length === 0
		? [{ schema: inputWords(input) }]
		: Object.entries(input).map(([field, schema]) => {
				const whose = fieldMarkWords(marks, field);
				return { field, schema, ...(whose === undefined ? {} : { whose }) };
			});

export function flowRow(
	flow: Flow,
	services: (offer: string) => OfferedService | undefined,
): FlowRow {
	const agentType = isAgentType(flow);
	const steps = drawnSteps(flow.steps ?? []).map((s) => s.step);
	const timers = steps.flatMap((s) => (s.kind === "timer" ? [s.name] : []));
	const chain = steps.flatMap((s) =>
		(s.kind === "step" && !isGate(s)) || s.kind === "ask" || s.kind === "timer"
			? [s]
			: [],
	);
	return {
		name: flow.name,
		module: flow.module,
		...(flow.version === undefined ? {} : { version: flow.version }),
		...(flow.input === undefined
			? {}
			: { input: inputOf(flow.input, flow.marks) }),
		migrations: Object.entries(flow.migrations ?? {}).map(([from, way]) => ({
			from,
			how: MIGRATION_WORDS[way],
		})),
		agentType,
		...(flow.actsFor === undefined ? {} : { actsFor: flow.actsFor }),
		...(flow.offers === undefined
			? {}
			: {
					offers: flow.offers.map((name) => {
						const service = services(name);
						const rule = service?.admits;
						const answers = flow.approvers?.[name];
						return {
							name,
							tool: service?.name ?? name,
							approval: flow.approval?.[name] === true,
							always: agentType && name === AGENT_TYPE_ACCESS,
							...(rule === undefined ? {} : { rule }),
							...(answers === undefined ? {} : { answers }),
						};
					}),
				}),
		steps: chain.filter((s) => s.kind !== "timer").length,
		chain: chain.map((s) => ({ name: s.name, ask: s.kind === "ask" })),
		waits: [
			...timers.map((name) => ({ name, who: TIMER, timer: true })),
			...Object.entries(flow.waits ?? {}).map(([name, rule]) => ({
				name,
				who:
					(agentType ? LOOP_ANSWERED_BY[name] : undefined) ??
					whoAnswers(rule.answer),
				timer: false,
				...(rule.notifies === undefined ? {} : { notifies: rule.notifies }),
				...(rule.marks === undefined
					? {}
					: { personal: marksWords(rule.marks).join("; ") }),
			})),
		].sort((a, b) => compareText(a.name, b.name)),
		...startsOf(flow),
		limits: Object.entries(flow.limits ?? {})
			.sort(([a], [b]) => compareText(a, b))
			.map(([name, value]) => ({ name, value: String(value) })),
	};
}

export const flowsOf = (manifest: Manifest): Flow[] =>
	manifest.modules
		.flatMap((m) => m.flows ?? [])
		.sort(
			(a, b) => compareText(a.module, b.module) || compareText(a.name, b.name),
		);

const NAME_W = 7;
const LINE_W = 6.1;
const PAD_X = 10;
const MIN_W = 110;
const MAX_W = 250;
const H1 = 44;
const H2 = 56;
const H3 = 70;
const ROW = 112;
const GAP = 34;
const LEAD = 56;
const DIAMOND = { w: 36, h: 32 };
const LOOP = 40;
const LOOP_STEP = 10;
const FRAME_PAD = 14;
const PAD = 16;
const RAIL = 26;
const ENDED = "ended for good, who and why recorded";

const holds = (
	n: DiagramNode,
): n is DiagramNode & {
	kind: keyof typeof HELD_BY;
} => Object.hasOwn(HELD_BY, n.kind);

const clip = (text: string, width: number, per: number): string => {
	const most = Math.floor((width - 2 * PAD_X) / per + 1e-6);
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length <= most
		? flat
		: `${flat.slice(0, Math.max(0, most - 1))}…`;
};

const widthOf = (text: string) => text.length * LINE_W;

const KEY = /^(?:\.\.\.[\s\S]+|[A-Za-z_$][\w$]*|"[^"]*"|'[^']*'|\[[^\]]*\])/;

function keysOf(text: string): string[] | undefined {
	const literal = text.trim();
	if (!literal.startsWith("{") || !literal.endsWith("}")) return undefined;
	const parts: string[] = [];
	let depth = 0;
	let quote = "";
	let from = 1;
	for (let i = 1; i < literal.length - 1; i++) {
		const c = literal[i] ?? "";
		if (quote !== "") {
			if (c === "\\") i++;
			else if (c === quote) quote = "";
		} else if (c === '"' || c === "'" || c === "`") quote = c;
		else if ("([{".includes(c)) depth++;
		else if (")]}".includes(c)) depth--;
		else if (c === "," && depth === 0) {
			parts.push(literal.slice(from, i));
			from = i + 1;
		}
	}
	parts.push(literal.slice(from, -1));
	const keys = parts
		.map((part) => part.trim())
		.filter((part) => part !== "")
		.map((part) => KEY.exec(part)?.[0].replace(/^["']|["']$/g, ""));
	return depth !== 0 ||
		quote !== "" ||
		keys.length === 0 ||
		keys.some((k) => k === undefined)
		? undefined
		: (keys as string[]);
}

const answers = (text: string): string =>
	`answers ${keysOf(text)?.join(", ") ?? text}`;

const centre = (row: number) => row * ROW + H3 / 2;

const runs = (under: readonly Step[]): string => {
	const services = under.flatMap((s) =>
		s.kind === "service" ? [dependencyName(s)] : [],
	);
	if (services.length === under.length && services.length > 0)
		return `calls ${services.join(", ")}`;
	return under
		.map((s) =>
			s.kind === "service"
				? `calls ${dependencyName(s)}`
				: s.kind === "answer"
					? answers(s.text)
					: s.kind === "continue"
						? `continues as ${s.flow}`
						: s.kind === "inline"
							? `runs ${s.text}`
							: describeStep(s),
		)
		.join("; ");
};

const ofText = (of: string) =>
	of.replace(/^(?:const|let)\s+/, "").replace(/\s+of\s+/, " of ");

const continues = (s: Step): boolean =>
	s.kind === "continue" ||
	(s.kind === "step" && everyStep(s.steps).some((u) => u.kind === "continue"));

type Words = { label: string; lines: string[] };

const ofWhom = (whose: Whose | undefined): string[] =>
	whose === undefined ? [] : [whoseWords(whose)];

function wordsOf(s: Step, flow: Flow): Words {
	if (isGate(s) && s.kind === "step")
		return { label: s.name, lines: [s.options ?? "", runs(s.steps)] };
	switch (s.kind) {
		case "step":
			return {
				label: s.name,
				lines: [
					s.options === undefined || s.steps.some((u) => u.kind === "service")
						? runs(s.steps)
						: s.options.replace(/^\{\s*([\s\S]*?)\s*\}$/, "$1"),
					...ofWhom(s.whose),
				],
			};
		case "timer":
			return { label: `wait ${s.name}`, lines: [TIMER] };
		case "wait": {
			const rule = flow.waits?.[s.name];
			return {
				label: `wait ${s.name}`,
				lines: [rule === undefined ? s.text : answeredBy(rule.answer)],
			};
		}
		case "guard":
			return { label: `guard ${s.name}`, lines: [s.text] };
		case "ask": {
			const turns = flow.asks?.find((a) => a.name === s.name)?.turns;
			const given = [
				...(s.tools === undefined || /^\[\s*\]$/.test(s.tools)
					? []
					: [`tools ${s.tools}`]),
				...(s.shape === undefined ? [] : [`shape ${s.shape.name}`]),
			];
			return {
				label: s.name,
				lines: [
					turns === undefined
						? "asks the model"
						: `asks the model, up to ${turns} turn${turns === 1 ? "" : "s"}`,
					...(given.length === 0 ? [] : [given.join(" · ")]),
					...ofWhom(s.whose),
				],
			};
		}
		case "answer":
			return { label: "completed", lines: [answers(s.text)] };
		case "refuse":
			return {
				label: "refused",
				lines: [
					`${s.reason} · next ${s.next}${s.refusal === undefined ? "" : ` · ${s.refusal}`}`,
				],
			};
		default: {
			const said = describeStep(s);
			return {
				label: s.kind,
				lines: [said.slice(s.kind.length).trim()].filter((l) => l !== ""),
			};
		}
	}
}

type Open = { readonly from: string; readonly at: Point };

type Placed = {
	readonly entry?: { readonly id: string; readonly at: Point };
	readonly opens: readonly Open[];
	readonly right: number;
	readonly bottom: number;
	readonly row: readonly string[];
};

type Laid = {
	readonly id: string;
	readonly kind: EdgeKind;
	readonly from: string;
	readonly to: string;
	readonly step?: string;
	readonly points: readonly Point[];
};

export function flowDiagram(flow: Flow): FlowDiagram {
	const nodes: DiagramNode[] = [];
	const edges: Laid[] = [];
	const labels: DiagramLabel[] = [];
	const segments: string[] = [];
	const boxes = new Map<string, Box>();

	const reach = new Map<number, number>();
	const add = (node: DiagramNode, row?: number) => {
		nodes.push(node);
		boxes.set(node.id, node.box);
		if (row !== undefined)
			reach.set(row, Math.max(reach.get(row) ?? 0, node.box.x + node.box.w));
		return node;
	};
	const edge = (
		kind: EdgeKind,
		from: string,
		to: string,
		points: readonly Point[],
		step?: string,
	) =>
		edges.push({
			id: `${kind}:${from}>${to}:${edges.length}`,
			kind,
			from,
			to,
			...(step === undefined ? {} : { step }),
			points,
		});
	const label = (
		text: string,
		at: Point,
		kind: DiagramLabel["kind"],
		anchor: DiagramLabel["anchor"] = "start",
	) => labels.push({ text, at, anchor, kind });

	const join = (opens: readonly Open[], entry: Placed["entry"]) => {
		if (entry === undefined) return;
		const [ex, ey] = entry.at;
		for (const o of opens) {
			const oy = o.at[1];
			const jx = ex - GAP / 2;
			edge(
				"next",
				o.from,
				entry.id,
				oy === ey ? [o.at, entry.at] : [o.at, [jx, oy], [jx, ey], entry.at],
			);
		}
	};

	const node = (s: Step, at: string, x: number, row: number): Placed => {
		const drawn = FROM_STEP[s.kind];
		const kind: NodeKind = isGate(s)
			? "gate"
			: drawn === "loop" || drawn === "branch"
				? "code"
				: drawn;
		const words = wordsOf(s, flow);
		const lines = words.lines.filter((l) => l !== "").slice(0, 3);
		const w = Math.min(
			MAX_W,
			Math.max(
				MIN_W,
				2 * PAD_X + words.label.length * NAME_W,
				2 * PAD_X + Math.max(0, ...lines.map(widthOf)),
			),
		);
		const h = lines.length > 2 ? H3 : lines.length > 1 ? H2 : H1;
		const cy = centre(row);
		const id = `n${nodes.length}`;
		add(
			{
				id,
				kind,
				step: at,
				label: clip(words.label, w, NAME_W),
				lines: lines.map((l) => clip(l, w, LINE_W)),
				box: { x, y: tenth(cy - h / 2), w: tenth(w), h },
			},
			row,
		);
		const ends = kind === "end" || kind === "refused" || continues(s);
		if (continues(s)) segments.push(id);
		return {
			entry: { id, at: [x, cy] },
			opens: ends ? [] : [{ from: id, at: [tenth(x + w), cy] }],
			right: tenth(x + w),
			bottom: row,
			row: [id],
		};
	};

	const branch = (
		s: Extract<Step, { kind: "branch" }>,
		at: string,
		from: number,
		row: number,
		loops: number,
	): Placed => {
		const under = [...reach].filter(([r]) => r > row).map(([, r]) => r);
		const x = Math.max(from, ...under.map((r) => r + GAP));
		const cy = centre(row);
		const cx = x + DIAMOND.w / 2;
		const id = `n${nodes.length}`;
		add(
			{
				id,
				kind: "branch",
				step: at,
				label: "",
				lines: [],
				box: {
					x,
					y: cy - DIAMOND.h / 2,
					w: DIAMOND.w,
					h: DIAMOND.h,
				},
			},
			row,
		);
		const right: Open = { from: id, at: [x + DIAMOND.w, cy] };
		label("no", [x + DIAMOND.w + 6, cy - 7], "plain");
		const otherwise = block(
			s.else ?? [],
			`${at}.else`,
			x + DIAMOND.w + GAP,
			row,
			loops,
		);
		join([right], otherwise.entry);
		const below = Math.max(row, otherwise.bottom) + 1;
		const taken = block(s.steps, `${at}.then`, x, below, loops);
		if (taken.entry !== undefined) {
			const [tx, ty] = taken.entry.at;
			const into = boxes.get(taken.entry.id);
			edge(
				"next",
				id,
				taken.entry.id,
				into !== undefined && into.x <= cx && cx <= into.x + into.w
					? [
							[cx, cy + DIAMOND.h / 2],
							[cx, into.y],
						]
					: [
							[cx, cy + DIAMOND.h / 2],
							[cx, ty],
							[tx, ty],
						],
			);
			label(
				`yes: ${clip(s.when, 360, LINE_W)}`,
				[cx + 8, cy + DIAMOND.h / 2 + 28],
				"branch",
			);
		}
		return {
			entry: { id, at: [x, cy] },
			opens: [
				...(otherwise.entry === undefined ? [right] : otherwise.opens),
				...taken.opens,
			],
			right: Math.max(
				x + DIAMOND.w,
				otherwise.right,
				taken.opens.length > 0 ? taken.right : 0,
			),
			bottom: Math.max(otherwise.bottom, taken.entry ? taken.bottom : row),
			row: [id, ...otherwise.row],
		};
	};

	const each = (
		s: Extract<Step, { kind: "each" }>,
		at: string,
		x: number,
		row: number,
		loops: number,
	): Placed => {
		const inner = block(s.steps, `${at}.each`, x + LEAD, row, loops + 1);
		const cy = centre(row);
		label("for each", [x + LEAD / 2 - 6, cy - 7], "plain", "middle");
		const first = boxes.get(inner.row[0] ?? "");
		const lastId = inner.row.at(-1) ?? "";
		const last = boxes.get(lastId);
		if (first === undefined || last === undefined || inner.entry === undefined)
			return node(s, at, x, row);
		const y = cy - H3 / 2 - LOOP - LOOP_STEP * loops;
		const x0 = Math.min(first.x + 16, first.x + first.w / 2);
		const x1 = Math.max(last.x + last.w - 16, last.x + last.w / 2);
		edge(
			"back",
			lastId,
			inner.entry.id,
			[
				[x1, last.y],
				[x1, y],
				[x0, y],
				[x0, first.y],
			],
			at,
		);
		label(
			`the next, ${ofText(s.of)}`,
			[(x0 + x1) / 2, y - 6],
			"branch",
			"middle",
		);
		return {
			entry: inner.entry,
			opens: inner.opens,
			right: inner.right,
			bottom: inner.bottom,
			row: inner.row,
		};
	};

	const block = (
		steps: readonly Step[],
		at: string,
		x: number,
		row: number,
		loops: number,
	): Placed => {
		let entry: Placed["entry"];
		let opens: readonly Open[] | undefined;
		let right = x;
		let bottom = row;
		const ids: string[] = [];
		let cx = x;
		steps.forEach((s, i) => {
			const here = at === "" ? String(i) : `${at}.${i}`;
			const placed =
				s.kind === "branch"
					? branch(s, here, cx, row, loops)
					: s.kind === "each"
						? each(s, here, cx, row, loops)
						: node(s, here, cx, row);
			if (placed.entry !== undefined) {
				if (opens !== undefined) join(opens, placed.entry);
				entry ??= placed.entry;
			}
			opens = placed.opens;
			right = placed.right;
			bottom = Math.max(bottom, placed.bottom);
			ids.push(...placed.row);
			cx = placed.right + GAP + (isGate(s) ? GAP : 0);
		});
		return {
			...(entry === undefined ? {} : { entry }),
			opens: opens ?? [],
			right,
			bottom,
			row: ids,
		};
	};

	const cy0 = centre(0);
	add({
		id: "start",
		kind: "start",
		label: "",
		lines: [],
		box: { x: 0, y: cy0 - 6, w: 12, h: 12 },
	});
	const steps = flow.steps ?? [];
	const retry = flow.waits?.retry;
	const lead = retry !== undefined && !steps.some(isGate) ? RAIL : 0;
	const body = block(steps, "", 12 + GAP + lead, 0, 0);
	join([{ from: "start", at: [12, cy0] }], body.entry);

	const gate = nodes.find((n) => n.kind === "gate");
	const framed = nodes.filter((n) => n.kind !== "start" && n.id !== gate?.id);
	let frame: Box | undefined;
	if ((gate !== undefined || retry !== undefined) && framed.length > 0) {
		const ids = new Set(framed.map((n) => n.id));
		const inside = around([
			...framed.map((n) => n.box),
			...edges
				.filter((e) => ids.has(e.from) && ids.has(e.to))
				.flatMap((e) => e.points.map(([x, y]) => ({ x, y, w: 0, h: 0 }))),
			...labels.map(labelBox),
		]);
		frame = {
			x: inside.x - FRAME_PAD,
			y: inside.y - FRAME_PAD,
			w: inside.w + 2 * FRAME_PAD,
			h: inside.h + 2 * FRAME_PAD,
		};
	}
	if (retry !== undefined && frame !== undefined) {
		const one = theStepHeld(nodes, labels, frame);
		if (one === undefined)
			frame = { ...frame, x: frame.x - RAIL, w: frame.w + RAIL };
		const below = frame.y + frame.h;
		const up = one === undefined ? frame.x + 8 : one.box.x + 20;
		const down = up + 12;
		const text = `waits retry, ${answeredBy(retry.answer)}`;
		const w = Math.min(MAX_W, Math.max(MIN_W, 2 * PAD_X + widthOf(text)));
		const box = { x: up - 20, y: below + 46, w, h: H1 };
		add({
			id: "held",
			kind: "held",
			label: "held",
			lines: [clip(text, w, LINE_W)],
			box,
		});
		const onto = one?.id ?? "steps";
		const foot = one === undefined ? below : one.box.y + one.box.h;
		edge("held", onto, "held", [
			[down, foot],
			[down, box.y],
		]);
		edge("back", "held", onto, [
			[up, box.y],
			[up, foot],
		]);
		const by = [...new Set(nodes.filter(holds).map((n) => HELD_BY[n.kind]))];
		label([...by, HELD_ANYWHERE].join(", "), [down + 10, below + 16], "held");
		label(
			one !== undefined
				? "retry: replayed, it runs again, its attempts afresh"
				: by.length > 0
					? "retry: replayed, the step that held runs again"
					: "retry: replayed, it goes on where it stopped",
			[down + 10, below + 31],
			"plain",
		);
		const ended = {
			x: box.x,
			y: box.y + H1 + 46,
			w: Math.min(MAX_W, Math.max(MIN_W, 2 * PAD_X + widthOf(ENDED))),
			h: H1,
		};
		add({
			id: "ended",
			kind: "ended",
			label: "ended",
			lines: [ENDED],
			box: ended,
		});
		edge("ended", "held", "ended", [
			[down, box.y + H1],
			[down, ended.y],
		]);
		label(EDGE_KINDS.ended, [down + 10, box.y + H1 + 26], "held");
	}
	const top = around([
		...nodes.map((n) => n.box),
		...labels.map(labelBox),
		...edges.flatMap((e) => e.points.map(([x, y]) => ({ x, y, w: 0, h: 0 }))),
		...(frame === undefined ? [] : [frame]),
	]).y;
	const ask = nodes.find((n) => n.kind === "ask");
	if (
		ask !== undefined &&
		isAgentType(flow) &&
		(flow.starts ?? []).includes(flow.name)
	)
		segments.push(ask.id);
	segments.forEach((id, i) => {
		const b = boxes.get(id);
		if (b === undefined) return;
		const y = top - 20 - 16 * i;
		const x = b.x + b.w / 2;
		edge("segment", id, "start", [
			[x, b.y],
			[x, y],
			[6, y],
			[6, cy0 - 6],
		]);
		label("into its next segment", [(6 + x) / 2, y - 6], "segment", "middle");
	});

	const all = around([
		...nodes.map((n) => n.box),
		...labels.map(labelBox),
		...edges.flatMap((e) => e.points.map(([x, y]) => ({ x, y, w: 0, h: 0 }))),
		...(frame === undefined ? [] : [frame]),
	]);
	const dx = PAD - all.x;
	const dy = PAD - all.y;
	const moved = (b: Box): Box => ({
		x: tenth(b.x + dx),
		y: tenth(b.y + dy),
		w: tenth(b.w),
		h: tenth(b.h),
	});
	const shift = ([x, y]: Point): Point => [tenth(x + dx), tenth(y + dy)];
	return {
		flow: flow.name,
		bounds: {
			x: 0,
			y: 0,
			w: tenth(all.w + 2 * PAD),
			h: tenth(all.h + 2 * PAD),
		},
		nodes: nodes.map((n) => ({ ...n, box: moved(n.box) })),
		edges: edges.map(({ points, ...e }) => ({
			...e,
			path: connectorPath(
				{
					id: e.id,
					from: e.from,
					to: e.to,
					points: points.map(shift),
					rooms: points.slice(1, -1).map(() => 0),
				},
				"square",
			),
		})),
		labels: labels.map((l) => ({ ...l, at: shift(l.at) })),
		...(frame === undefined ? {} : { frame: moved(frame) }),
	};
}

function theStepHeld(
	nodes: readonly DiagramNode[],
	labels: readonly DiagramLabel[],
	frame: Box,
): DiagramNode | undefined {
	const able = nodes.filter(holds);
	const one = able[0];
	if (able.length !== 1 || one === undefined) return undefined;
	const foot = one.box.y + one.box.h;
	const column = {
		x: one.box.x + 12,
		y: foot,
		w: 28,
		h: frame.y + frame.h - foot,
	};
	return [
		...nodes.filter((n) => n !== one).map((n) => n.box),
		...labels.map(labelBox),
	].some((b) => overlaps(b, column))
		? undefined
		: one;
}

function labelBox(l: DiagramLabel): Box {
	const w = widthOf(l.text);
	return {
		x: l.anchor === "middle" ? l.at[0] - w / 2 : l.at[0],
		y: l.at[1] - 8,
		w,
		h: 12,
	};
}

function around(boxes: readonly Box[]): Box {
	if (boxes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	const r = Math.max(...boxes.map((b) => b.x + b.w));
	const b = Math.max(...boxes.map((v) => v.y + v.h));
	return { x, y, w: r - x, h: b - y };
}

const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function diagramProblems(flow: Flow, diagram: FlowDiagram): string[] {
	const found: string[] = [];
	const drawn = [
		...diagram.nodes.flatMap((n) => (n.step === undefined ? [] : [n.step])),
		...diagram.edges.flatMap((e) => (e.step === undefined ? [] : [e.step])),
	];
	for (const { at } of drawnSteps(flow.steps ?? [])) {
		const times = drawn.filter((d) => d === at).length;
		if (times !== 1) found.push(`step ${at} drawn ${times} times`);
	}
	for (const d of drawn)
		if (!drawnSteps(flow.steps ?? []).some((s) => s.at === d))
			found.push(`${d} drawn and no step`);
	const ends = new Set([
		...diagram.nodes.map((n) => n.id),
		...(diagram.frame === undefined ? [] : ["steps"]),
	]);
	for (const e of diagram.edges) {
		if (!ends.has(e.from) || !ends.has(e.to))
			found.push(`edge ${e.id} joins what is not placed`);
		if (e.path.segments.length === 0) found.push(`edge ${e.id} not routed`);
	}
	const retry = diagram.edges.find(
		(e) => e.kind === "back" && e.from === "held",
	);
	if (retry !== undefined) {
		const end = retry.path.segments.at(-1)?.to;
		const onto =
			retry.to === "steps"
				? diagram.frame
				: diagram.nodes.find((n) => n.id === retry.to)?.box;
		if (
			end === undefined ||
			onto === undefined ||
			Math.abs(end[1] - (onto.y + onto.h)) > 0.2 ||
			end[0] <= onto.x ||
			end[0] >= onto.x + onto.w
		)
			found.push(`the retry ends off ${retry.to}`);
		else if (
			retry.to === "steps" &&
			diagram.nodes.some(
				(n) =>
					n.box.y < end[1] && n.box.x <= end[0] && end[0] <= n.box.x + n.box.w,
			)
		)
			found.push("the retry ends under a step it may not run");
	}
	diagram.nodes.forEach((a, i) => {
		for (const b of diagram.nodes.slice(i + 1))
			if (overlaps(a.box, b.box)) found.push(`${a.id} over ${b.id}`);
	});
	const { w, h } = diagram.bounds;
	for (const n of diagram.nodes)
		if (
			n.box.x < 0 ||
			n.box.y < 0 ||
			n.box.x + n.box.w > w ||
			n.box.y + n.box.h > h
		)
			found.push(`${n.id} outside the bounds`);
	return found;
}
