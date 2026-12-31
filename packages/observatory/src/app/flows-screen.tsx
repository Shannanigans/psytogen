import { Fragment, useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import {
	type DiagramNode,
	EDGE_KINDS,
	type EdgeKind,
	type FlowDiagram,
	type FlowRow,
	FRAME,
	NODE_KINDS,
	type NodeKind,
} from "../diagram.js";
import type { ActOn } from "../frame.js";
import {
	type Answered,
	inner,
	type Reading,
	readOf,
	said,
} from "../reading.js";
import type {
	DatabaseRead,
	FlowCountsRead,
	FlowRead,
	FlowsRead,
} from "../reads.js";
import type { Path } from "../route.js";
import { flowAddress, screenAddress, type Where } from "./addresses.js";
import { OfferLine } from "./agents-screen.js";
import { useFlowsView } from "./flows-view.js";
import { useActs } from "./frame.js";
import {
	anyCounted,
	countWords,
	flowSideOf,
	openAdded,
	openCountsOf,
	openOf,
	openOfFlows,
	type Reached,
} from "./instances.js";
import { useInstancesView } from "./instances-view.js";
import { pathD } from "./map-drawing.js";
import { useEvents, useJournal, useRead, useWhere } from "./served.js";

const versionOf = (f: FlowRow) =>
	f.version !== undefined ? `v${f.version}` : f.agentType ? "agent type" : "—";

const limitName = (name: string) => name.toLowerCase().replace(/_/g, " ");

function useFlowCounts(where: Where): Reading<FlowCountsRead> | undefined {
	const { changes } = useEvents();
	const journal = useJournal();
	const tick = changes + journal;
	const database = readOf(useRead<DatabaseRead>(where, tick, ["database"]));
	const answering = database?.database === "answering";
	const counts = inner(
		useRead<Answered<FlowCountsRead>>(where, answering ? tick : -1, [
			"flowCounts",
		]),
	);
	return answering ? counts : undefined;
}

export function FlowsScreen() {
	const { flow } = useParams();
	const where = useWhere();
	const navigate = useNavigate();
	const { changes } = useEvents();
	const { setFlow, setBefores, setAfters, setPick } = useInstancesView();
	const { setShown } = useFlowsView();
	const list = useRead<FlowsRead>(where, changes, ["flows"]);
	const counts = useFlowCounts(where);
	const read = counts === undefined ? undefined : readOf(counts);
	const listed = readOf(list)?.flows;
	useEffect(() => {
		setShown(
			listed === undefined
				? undefined
				: {
						flows: listed.length,
						open:
							read &&
							openOfFlows(
								read,
								listed.map((f) => f.name),
							),
					},
		);
	}, [listed, read, setShown]);
	useEffect(() => () => setShown(undefined), [setShown]);
	const rows = listed ?? [];
	const chosen = flow ?? rows[0]?.name;
	const at = rows.findIndex((f) => f.name === chosen);
	const unknown = listed !== undefined && at < 0;
	const one = useRead<FlowRead>(
		where,
		changes,
		chosen === undefined || unknown ? undefined : ["flow", chosen],
	);
	const drawn = readOf(one);
	const shown = drawn?.row.name === chosen ? drawn : undefined;
	const choose = (i: number) => {
		const next = rows[Math.max(0, Math.min(rows.length - 1, i))];
		if (next !== undefined)
			navigate(flowAddress(where, next.name), { replace: true });
	};
	const toInstances = () => {
		if (chosen === undefined || unknown) return;
		setFlow(chosen);
		setBefores([]);
		setAfters([]);
		setPick({ id: undefined, at: 0 });
		navigate(screenAddress(where, "instances"));
	};
	const acts: Record<ActOn<"flows">, (press: string) => void> = {
		"flow-up": () => choose(at - 1),
		"flow-down": () => choose(at + 1),
		numbered: (press) => choose(Number(press) - 1),
		"flow-instances": toInstances,
		"to-map": () => navigate(screenAddress(where, "map")),
	};
	useActs(acts);

	return (
		<main className="screen flows-screen" aria-label="the flows">
			<section className="pane flows-list focused">
				<div className="pane-head">
					<span className="title">Flows</span>
					<span className="meta">
						read from the code, as the map reads them
					</span>
				</div>
				{said(list, {
					reading: () => <div className="note-line">reading the flows…</div>,
					failed: (line) => <div className="note-line">{line}</div>,
					read: () => undefined,
				})}
				{listed?.length === 0 && (
					<div className="note-line">This project declares no flow.</div>
				)}
				{rows.length > 0 && (
					<div className="pane-body">
						<div className="row head flow-cols">
							<span>module</span>
							<span>flow</span>
							<span className="num">version</span>
							<span className="num">steps</span>
							<span>waits</span>
							<span>starts</span>
							<span>continues into a next segment</span>
							<span className="num">open instances</span>
						</div>
						{rows.map((f, i) => (
							<button
								type="button"
								key={f.name}
								className={i === at ? "row flow-cols sel" : "row flow-cols"}
								aria-current={i === at ? "true" : undefined}
								onClick={() => choose(i)}
							>
								<span className="dimv">{f.module}</span>
								<span className="v">{f.name}</span>
								<span className={f.version === undefined ? "num lowv" : "num"}>
									{versionOf(f)}
								</span>
								<span className="num">{f.steps}</span>
								<span className="dimv">
									{f.waits.length === 0
										? "none"
										: f.waits.map((w) => w.name).join(", ")}
								</span>
								<span className={f.starts.length === 0 ? "lowv" : "dimv"}>
									{f.starts.length === 0 ? "none" : f.starts.join(", ")}
								</span>
								<span className={f.continues ? undefined : "lowv"}>
									{f.continues ? "yes" : "no"}
								</span>
								<OpenCell page={read} flow={f.name} />
							</button>
						))}
					</div>
				)}
			</section>
			{rows.length > 0 && (
				<section className="pane flow-one">
					<div className="pane-head">
						<span className="title">
							{shown === undefined
								? (chosen ?? "")
								: shown.row.version !== undefined
									? `${shown.row.name} · version ${shown.row.version}`
									: shown.row.agentType
										? `${shown.row.name} · an agent type`
										: shown.row.name}
						</span>
						<span className="meta">
							{shown?.row.agentType
								? "an agent type, drawn from what the map reads of it: its loop is the run time's"
								: "drawn from its steps in the code"}
						</span>
					</div>
					{shown === undefined ? (
						<div className="note-line">
							{unknown
								? `no flow ${chosen ?? ""} in this project`
								: said(one, {
										reading: () => "drawing the flow…",
										failed: (line) => line,
										read: () => "drawing the flow…",
									})}
						</div>
					) : (
						<FlowOne read={shown} counts={counts} toInstances={toInstances} />
					)}
				</section>
			)}
		</main>
	);
}

function OpenCell({
	page,
	flow,
}: {
	page: FlowCountsRead | undefined;
	flow: string;
}) {
	const open = page === undefined ? undefined : openOf(page, flow);
	return (
		<span
			className={open === undefined || !anyCounted(open) ? "num lowv" : "num"}
		>
			{open === undefined ? "–" : countWords(open)}
		</span>
	);
}

export function FlowOne({
	read,
	counts,
	toInstances,
}: {
	read: FlowRead;
	counts: Reading<FlowCountsRead> | undefined;
	toInstances: () => void;
}) {
	const { row, diagram } = read;
	const page = counts === undefined ? undefined : readOf(counts);
	const own = page === undefined ? undefined : openCountsOf(page, row.name);
	const open = own === undefined ? undefined : openAdded(own);
	return (
		<div className="fone-body">
			<div className="fone-chart">
				<FlowDrawing diagram={diagram} />
				<Legend diagram={diagram} />
			</div>
			<aside className="fone-side">
				<div className="sect">
					<div className="label">
						Instances
						<span className="cnt">
							{open === undefined ? "–" : `${countWords(open)} open`}
						</span>
					</div>
					{counts !== undefined &&
						said(counts, {
							reading: () => null,
							failed: (line) => <div className="note-line">{line}</div>,
							read: () =>
								own !== undefined && (
									<div className="kv-grid">
										{flowSideOf(own).map((line) => (
											<Fragment key={line.words}>
												<span className="label">{line.words}</span>
												<span className={line.needs ? "st-held" : undefined}>
													{line.counts}
												</span>
											</Fragment>
										))}
									</div>
								),
						})}
					<div className="fone-go">
						<button
							type="button"
							className="press primary"
							onClick={toInstances}
						>
							<kbd>⏎</kbd>its instances
						</button>
					</div>
				</div>
				<div className="sect">
					<div className="label">
						Waits<span className="cnt">{row.waits.length}</span>
					</div>
					<div className="kv-grid">
						{row.waits.length === 0 ? (
							<span className="lowv">none</span>
						) : (
							row.waits.map((w) => (
								<Fragment key={w.name}>
									<span className="label">{w.name}</span>
									<span>
										{w.timer ? w.who : `answered by ${w.who}`}
										{w.notifies !== undefined &&
											`; notifies whom its agent names, at most ${w.notifies}`}
										{w.personal !== undefined && `; payload: ${w.personal}`}
									</span>
								</Fragment>
							))
						)}
					</div>
				</div>
				{row.input !== undefined && (
					<div className="sect">
						<div className="label">
							Input
							{row.input.some((i) => i.field !== undefined) && (
								<span className="cnt">{row.input.length}</span>
							)}
						</div>
						<div className="kv-grid">
							{row.input.map(({ field, schema, whose }) =>
								field === undefined ? (
									<span key={schema}>{schema}</span>
								) : (
									<Fragment key={field}>
										<span className="label">{field}</span>
										<span className="cut" title={schema}>
											{schema}
										</span>
										{whose !== undefined && (
											<>
												<span className="label" />
												<span>{whose}</span>
											</>
										)}
									</Fragment>
								),
							)}
						</div>
					</div>
				)}
				{row.migrations.length > 0 && (
					<div className="sect">
						<div className="label">
							Migrates from<span className="cnt">{row.migrations.length}</span>
						</div>
						<div className="kv-grid">
							{row.migrations.map(({ from, how }) => (
								<Fragment key={from}>
									<span className="label">version {from}</span>
									<span>{how}</span>
								</Fragment>
							))}
						</div>
					</div>
				)}
				{row.agentType && row.offers !== undefined && (
					<div className="sect">
						<div className="label">
							Offers<span className="cnt">{row.offers.length}</span>
						</div>
						{row.offers.map((tool) => (
							<OfferLine key={tool.name} tool={tool} configured={undefined} />
						))}
					</div>
				)}
				{row.starts.length > 0 && (
					<div className="sect">
						<div className="label">
							Starts<span className="cnt">{row.starts.length}</span>
						</div>
						<div className="kv-grid">
							{row.starts.map((s) => (
								<Fragment key={s}>
									<span className="label">flow</span>
									<span>{s}</span>
								</Fragment>
							))}
						</div>
					</div>
				)}
				{row.limits.length > 0 && (
					<div className="sect">
						<div className="label">
							Limits<span className="cnt">{row.limits.length}</span>
						</div>
						<div className="kv-grid">
							{row.limits.map((l) => (
								<Fragment key={l.name}>
									<span className="label">{limitName(l.name)}</span>
									<span>{l.value}</span>
								</Fragment>
							))}
						</div>
					</div>
				)}
			</aside>
		</div>
	);
}

function arrowD(path: Path): string {
	const last = path.segments.at(-1);
	if (last === undefined) return "";
	const [x, y] = last.to;
	const [px, py] =
		last.kind === "line"
			? (path.segments.at(-2)?.to ?? path.from)
			: last.kind === "quad"
				? last.control
				: last.controls[1];
	const dx = Math.sign(x - px);
	const dy = Math.sign(y - py);
	return dx !== 0
		? `M${x} ${y}l${-7 * dx} -4v8z`
		: `M${x} ${y}l-4 ${-7 * dy}h8z`;
}

const DIAMOND = (b: DiagramNode["box"]) =>
	`M${b.x + b.w / 2} ${b.y}l${b.w / 2} ${b.h / 2}l${-b.w / 2} ${b.h / 2}l${-b.w / 2} ${-b.h / 2}z`;

function Node({
	node,
	here,
	reached,
	fact,
}: {
	node: DiagramNode;
	here?: string;
	reached?: "done" | "unreached";
	fact?: boolean;
}) {
	const b = node.box;
	const at = `${here === undefined ? "" : ` here ${here}`}${reached === undefined ? "" : ` ${reached}`}${fact === true ? " fact" : ""}`;
	if (node.kind === "start")
		return (
			<circle
				className="fd-start"
				cx={b.x + b.w / 2}
				cy={b.y + b.h / 2}
				r={b.w / 2}
			/>
		);
	if (node.kind === "branch")
		return (
			<g className={`n fd k-branch${at}`} data-step={node.step}>
				<path className="cb" d={DIAMOND(b)} />
				{here !== undefined && <Here box={b} />}
				{fact === true && <Bracket box={b} />}
			</g>
		);
	const name =
		node.lines.length === 0
			? b.y + b.h / 2
			: node.lines.length === 1
				? b.y + b.h / 2 - 7
				: b.y + 14;
	return (
		<g className={`n fd k-${node.kind}${at}`} data-step={node.step}>
			<rect className="cb" x={b.x} y={b.y} width={b.w} height={b.h} />
			{here !== undefined && <Here box={b} />}
			{fact === true && <Bracket box={b} />}
			{node.kind === "ask" && (
				<rect
					className="fd-inner"
					x={b.x + 3}
					y={b.y + 3}
					width={b.w - 6}
					height={b.h - 6}
				/>
			)}
			<text className="fd-name" x={b.x + 10} y={name}>
				{node.label}
			</text>
			{node.lines.map((line, i) => (
				<text className="fd-sub" key={line} x={b.x + 10} y={name + 15 + 14 * i}>
					{line}
				</text>
			))}
		</g>
	);
}

function Here({ box }: { box: DiagramNode["box"] }) {
	const x = box.x + 12;
	return (
		<>
			<path className="fd-here" d={`M${x} ${box.y - 3}l-7 -10h14z`} />
			<text className="fd-here-word" x={x + 11} y={box.y - 7}>
				here
			</text>
		</>
	);
}

const BRACKET = 6;

function Bracket({ box }: { box: DiagramNode["box"] }) {
	const [x0, y0, x1, y1] = [
		box.x - 5,
		box.y - 5,
		box.x + box.w + 5,
		box.y + box.h + 5,
	];
	const n = BRACKET;
	return (
		<path
			className="fd-fact"
			d={`M${x0} ${y0 + n}V${y0}H${x0 + n}M${x1 - n} ${y0}H${x1}V${y0 + n}M${x1} ${y1 - n}V${y1}H${x1 - n}M${x0 + n} ${y1}H${x0}V${y1 - n}`}
		/>
	);
}

export function FlowDrawing({
	diagram,
	here,
	reached,
	fact,
	fit,
}: {
	diagram: FlowDiagram;
	here?: { readonly nodes: ReadonlySet<string>; readonly tone: string };
	reached?: Reached;
	fact?: ReadonlySet<string>;
	fit?: boolean;
}) {
	const reachOf = (id: string) =>
		reached?.done.has(id)
			? ("done" as const)
			: reached?.unreached.has(id)
				? ("unreached" as const)
				: undefined;
	const { w, h } = diagram.bounds;
	const fitted = `min(calc(${h} * var(--unit)), var(--chart-most))`;
	return (
		<svg
			className="fd-svg"
			width={w}
			height={h}
			{...(fit === true ? { style: { height: fitted } } : {})}
			viewBox={`0 0 ${w} ${h}`}
			role="img"
			aria-label={`${diagram.flow}, its steps and waits`}
		>
			{diagram.frame !== undefined && (
				<rect
					className="fd-frame"
					x={diagram.frame.x}
					y={diagram.frame.y}
					width={diagram.frame.w}
					height={diagram.frame.h}
				/>
			)}
			{diagram.edges.map((e) => (
				<g key={e.id}>
					<path
						className={`e fd-e k-${e.kind}`}
						strokeLinejoin="round"
						d={pathD(e.path)}
					/>
					<path className={`fd-arrow k-${e.kind}`} d={arrowD(e.path)} />
				</g>
			))}
			{diagram.nodes.map((n) => {
				const reach = reachOf(n.id);
				return (
					<Node
						key={n.id}
						node={n}
						{...(here?.nodes.has(n.id) ? { here: here.tone } : {})}
						{...(reach === undefined ? {} : { reached: reach })}
						{...(fact?.has(n.id) ? { fact: true } : {})}
					/>
				);
			})}
			{diagram.labels.map((l) => (
				<text
					key={`${l.at[0]} ${l.at[1]} ${l.text}`}
					className={`fd-label k-${l.kind}`}
					x={l.at[0]}
					y={l.at[1]}
					textAnchor={l.anchor}
				>
					{l.text}
				</text>
			))}
		</svg>
	);
}

const TRACE_KINDS: ReadonlySet<string> = new Set<NodeKind | EdgeKind>([
	"step",
	"ask",
	"wait",
	"branch",
	"end",
	"held",
	"back",
	"segment",
]);

export function Legend({
	diagram,
	trace,
	here,
	reached,
	fact,
}: {
	diagram: FlowDiagram;
	trace?: boolean;
	here?: boolean;
	reached?: "run" | "segment";
	fact?: boolean;
}) {
	const nodes = (Object.keys(NODE_KINDS) as NodeKind[]).filter(
		(k) =>
			diagram.nodes.some((n) => n.kind === k) &&
			(trace !== true || TRACE_KINDS.has(k)),
	);
	const edges = (Object.keys(EDGE_KINDS) as EdgeKind[]).filter(
		(k) =>
			diagram.edges.some((e) => e.kind === k) &&
			(trace !== true || TRACE_KINDS.has(k)),
	);
	return (
		<div className="fd-legend">
			{nodes.map((k) => (
				<div className="fd-lg" key={k}>
					<svg
						className={`n fd k-${k}`}
						width={30}
						height={20}
						viewBox="0 0 30 20"
						aria-hidden="true"
					>
						{k === "start" ? (
							<circle className="fd-start" cx={15} cy={10} r={6} />
						) : k === "branch" ? (
							<path className="cb" d="M15 1l11 9l-11 9l-11 -9z" />
						) : (
							<>
								<rect className="cb" x={2} y={3} width={26} height={14} />
								{k === "ask" && (
									<rect
										className="fd-inner"
										x={4.5}
										y={5.5}
										width={21}
										height={9}
									/>
								)}
							</>
						)}
					</svg>
					<span>{NODE_KINDS[k]}</span>
				</div>
			))}
			{diagram.frame !== undefined && trace !== true && (
				<div className="fd-lg">
					<svg width={30} height={20} viewBox="0 0 30 20" aria-hidden="true">
						<rect className="fd-frame" x={2} y={3} width={26} height={14} />
					</svg>
					<span>{FRAME}</span>
				</div>
			)}
			{edges.map((k) => (
				<div className="fd-lg" key={k}>
					<svg width={30} height={20} viewBox="0 0 30 20" aria-hidden="true">
						<path className={`e fd-e k-${k}`} d="M2 10H22" />
						<path className={`fd-arrow k-${k}`} d="M28 10l-7 -4v8z" />
					</svg>
					<span>{EDGE_KINDS[k]}</span>
				</div>
			))}
			{here === true && (
				<div className="fd-lg">
					<svg
						className="n fd k-step here"
						width={30}
						height={20}
						viewBox="0 0 30 20"
						aria-hidden="true"
					>
						<rect className="cb" x={2} y={8} width={26} height={11} />
						<path className="fd-here" d="M9 6l-5 -6h10z" />
					</svg>
					<span>this instance is here</span>
				</div>
			)}
			{fact === true && (
				<div className="fd-lg">
					<svg
						className="n fd k-step fact"
						width={30}
						height={20}
						viewBox="0 0 30 20"
						aria-hidden="true"
					>
						<rect className="cb" x={6} y={5} width={18} height={10} />
						<path
							className="fd-fact"
							d="M2 6V2H6M24 2H28V6M28 14V18H24M6 18H2V14"
						/>
					</svg>
					<span>the fact chosen</span>
				</div>
			)}
			{reached !== undefined && (
				<>
					<div className="fd-lg">
						<svg
							className="n fd k-step done"
							width={30}
							height={20}
							viewBox="0 0 30 20"
							aria-hidden="true"
						>
							<rect className="cb" x={2} y={3} width={26} height={14} />
						</svg>
						<span>{`done in this ${reached}`}</span>
					</div>
					<div className="fd-lg">
						<svg
							className="n fd k-step unreached"
							width={30}
							height={20}
							viewBox="0 0 30 20"
							aria-hidden="true"
						>
							<rect className="cb" x={2} y={3} width={26} height={14} />
						</svg>
						<span className="lowv">not reached</span>
					</div>
				</>
			)}
		</div>
	);
}
