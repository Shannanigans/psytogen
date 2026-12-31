import { Fragment, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { type ActOn, EVAL_RUNS_A_PAGE } from "../frame.js";
import { readOf, said } from "../reading.js";
import type {
	Cell,
	EvalCaseRead,
	EvalEntry,
	EvalRead,
	EvalRunsRead,
	EvalsRead,
	KeptRead,
} from "../reads.js";
import { evalAddress, flowAddress, queryOf } from "./addresses.js";
import { askedTone, useEvalActs } from "./eval-acts.js";
import {
	answeredWords,
	type CaseMark,
	type Column,
	caseStandingOf,
	casesWords,
	columnsOf,
	committedWords,
	commitWords,
	credits,
	differWords,
	type FactRow,
	fromFailure,
	type Holding,
	holdingOf,
	keyOf,
	leftOf,
	type Mark,
	marksByChange,
	marksOf,
	personIs,
	personWords,
	pointsCuttingAt,
	pointsWords,
	type ReplayedPane,
	replayedMarksOf,
	replayedPaneOf,
	replayedSays,
	rowsOf,
	ruledWords,
	type Shown,
	sameSlot,
	sizeWords,
	slotsOf,
	spentWords,
	standingOf,
	type TableRow,
	tableRowsOf,
} from "./evals.js";
import { useActs } from "./frame.js";
import {
	clockOf,
	factSays,
	factStep,
	factWords,
	kindWords,
	span,
	whole,
} from "./instances.js";
import { keyOf as pressOf, titleOf } from "./keys.js";
import { useOpenFile } from "./open-file.js";
import { useEvalsTold, useEvents, useRead, useWhere } from "./served.js";
import { DRAWS_MACHINE, drawsAct, drawsScreen, WRITTEN } from "./source.js";
import { useToast } from "./toast.js";

type Focus = "list" | "grid" | "history";

const creditsOf = (fact: KeptRead): number | undefined => {
	const cost = fact.payload.cost;
	return typeof cost === "object" &&
		cost !== null &&
		"credits" in cost &&
		typeof cost.credits === "number"
		? cost.credits
		: undefined;
};

const passWords = (e: EvalEntry): string => e.passText ?? "its rule not read";

const NOTHING = () => {};

const useAsking: typeof useEvalActs = WRITTEN
	? () => ({
			askRun: NOTHING,
			askAccept: NOTHING,
			askStop: NOTHING,
			asked: undefined,
			untaken: undefined,
			notTaken: NOTHING,
			going: false,
			drawn: null,
			keys: { "act-confirm": NOTHING, "act-cancel": NOTHING },
		})
	: useEvalActs;

const unfoldedOf = (
	folds: ReadonlyMap<string, ReadonlySet<string>>,
	e: EvalEntry,
): ReadonlySet<string> =>
	folds.get(e.name) ??
	new Set(e.cases.length === 1 ? e.cases.map((k) => k.name) : []);

const MARK_GLYPH: Readonly<Record<CaseMark, string>> = {
	pass: "●",
	fail: "▲",
	none: "○",
};

const MARK_SAYS: Readonly<Record<CaseMark, string>> = {
	pass: "passes",
	fail: "fails",
	none: "none committed",
};

const ByOutcome = ({ shown }: { shown: Shown }) =>
	shown.by === "outcome" ? <span className="chip">by outcome</span> : null;

function ResultCell({
	holding,
	selected,
	committed,
	choose,
}: {
	holding: Holding;
	selected: boolean;
	committed: boolean;
	choose: () => void;
}) {
	const names = [
		"gc cell",
		committed ? "committed" : "",
		selected ? "sel" : "",
		holding.kind === "empty" ? "empty" : "",
		holding.kind === "result" && !committed
			? holding.agrees
				? "agrees"
				: "disagrees"
			: "",
	]
		.filter(Boolean)
		.join(" ");
	return (
		<button
			type="button"
			className={names}
			aria-current={selected ? "true" : undefined}
			onClick={choose}
		>
			{holding.kind === "empty" && holding.words}
			{holding.kind === "unfinished" && (
				<>
					<span className="vd">{holding.words}</span>
					{holding.line !== undefined && (
						<span className="sub">{holding.line}</span>
					)}
				</>
			)}
			{holding.kind === "result" && (
				<>
					<span className="ruled-line">
						<span className={`vd ${holding.shown.verdict}`}>
							{holding.shown.verdict}
						</span>{" "}
						· score {holding.shown.score} <ByOutcome shown={holding.shown} />
					</span>
					<span className="sub ag">
						{committed ? holding.shown.reason : holding.agreement}
					</span>
					<span className="sub">
						{differWords(holding.shown.differing.length)} ·{" "}
						{spentWords(holding.shown)}
					</span>
				</>
			)}
		</button>
	);
}

function HeadRow({
	e,
	head,
	columns,
	chosen,
	col,
	folded,
	choose,
}: {
	e: EvalEntry;
	head: EvalCaseRead;
	columns: readonly Column[];
	chosen: boolean;
	col: number;
	folded: boolean;
	choose: (n: number) => void;
}) {
	const standing = caseStandingOf(e, head.name);
	const left = leftOf(e, head.name);
	return (
		<div className={`gr-row case-head${chosen ? " chosen" : ""}`}>
			<button type="button" className="gc lead" onClick={() => choose(col)}>
				<span className="line nm">
					<span className="fold">{folded ? "▸" : "▾"}</span>
					<span className="v" title={head.name}>
						{head.name}
					</span>
					<span className={`st ${standing.tone}`}>{standing.words}</span>
				</span>
				<span className="sub line">
					{head.outcome && <span className="chip">outcome</span>}
					{head.outcome && fromFailure(head) && " · "}
					{fromFailure(head) && <span className="r">from a failure</span>}
					{!head.outcome &&
						!fromFailure(head) &&
						(head.history === null
							? "not recorded yet"
							: `${keyOf(head.history.id, e.flow)} · ${head.history.count} facts`)}
				</span>
			</button>
			{columns.map((k, n) => {
				const names = `gc cell${n === col && chosen ? " sel" : ""}${k.kind === "committed" ? " committed" : ""}`;
				if (k.kind === "committed")
					return (
						<button
							type="button"
							key="committed"
							className={names}
							onClick={() => choose(n)}
						>
							<span className="marks">
								{marksByChange(e, head.name).map((g) => (
									<span className="group" key={g.change}>
										<span className="lowv">{g.change}</span>{" "}
										{g.marks.map(({ point, mark }) => (
											<span
												key={point}
												className={`mk ${mark}`}
												role="img"
												aria-label={MARK_SAYS[mark]}
											>
												{MARK_GLYPH[mark]}
											</span>
										))}
									</span>
								))}
							</span>
							{left.length > 0 && (
								<span className="sub">
									{left.map((p) => `${p} left out`).join(" · ")}
								</span>
							)}
						</button>
					);
				const result = k.run.case === head.name ? k.run.result : undefined;
				return (
					<button
						type="button"
						key={k.run.file}
						className={names}
						onClick={() => choose(n)}
					>
						{k.run.case === head.name && (
							<>
								<span className="line">
									{result === undefined ? (
										<span className="vd">{k.run.state}</span>
									) : (
										<>
											<span
												className={`mk ${result.verdict}`}
												role="img"
												aria-label={MARK_SAYS[result.verdict]}
											>
												{MARK_GLYPH[result.verdict]}
											</span>{" "}
											<span className={`vd ${result.verdict}`}>
												{result.verdict}
											</span>{" "}
											· {result.score}
										</>
									)}
								</span>
								<span className="sub">
									{k.run.point} · {k.run.change}
								</span>
							</>
						)}
					</button>
				);
			})}
		</div>
	);
}

function FactLine({
	fact,
	seq,
	t0,
	differs,
	selected,
	choose,
}: {
	fact: KeptRead | undefined;
	seq: number;
	t0: number;
	differs: boolean;
	selected: boolean;
	choose: () => void;
}) {
	return (
		<button
			type="button"
			className={`row fact-cols eval-facts${differs ? " differs" : ""}${selected ? " sel" : ""}`}
			aria-current={selected ? "true" : undefined}
			onClick={choose}
		>
			<span className="num">
				{seq}
				{differs && <span className="ne"> ≠</span>}
			</span>
			{fact === undefined ? (
				<span className="lowv">—</span>
			) : (
				<>
					<span className="dimv">
						+{span(Date.parse(fact.recordedAt) - t0)}
					</span>
					<span>{kindWords(fact)}</span>
					<span className="v">{factStep(fact) ?? ""}</span>
					<span className="dimv">{factWords(fact) ?? ""}</span>
					<span className="num dimv">{creditsOf(fact) ?? ""}</span>
				</>
			)}
		</button>
	);
}

function Lines({
	own,
	slots,
}: {
	own: readonly Mark[];
	slots: readonly Mark[];
}) {
	return (
		<>
			{slots.map((m) => {
				const mine = own.find((o) => sameSlot(o, m));
				return mine === undefined ? (
					<div className="hist-mark blank" key={m.line} />
				) : (
					<div
						className={`hist-mark ${mine.cut ? "cut" : mine.left ? "left" : "pin"}`}
						key={m.line}
					>
						<span>{mine.line}</span>
					</div>
				);
			})}
		</>
	);
}

const FACT_HEADS = (
	<div className="row head fact-cols eval-facts">
		<span className="num">seq</span>
		<span>after</span>
		<span>fact</span>
		<span>step</span>
		<span>what it says</span>
		<span className="num">credits</span>
	</div>
);

function CasePane({
	entry,
	head,
	folded,
	most,
}: {
	entry: EvalRead;
	head: EvalCaseRead;
	folded: boolean;
	most: number | undefined;
}) {
	const history = head.history;
	const last = history?.last ?? null;
	const outcome = entry.history.outcome;
	const standing = caseStandingOf(entry, head.name);
	const file = `cases/${head.name}`;
	return (
		<>
			<div className="side-label label">
				Case {head.name}
				<span className="lowv">
					<kbd>space</kbd> {folded ? "unfolds" : "folds"} it
				</span>
			</div>
			<div className="sect case-outcome">
				<div className="kv-head">
					<span className="label">Outcome</span>
					<span className="lowv">
						{head.outcome ? `${file}.outcome.md` : "none"}
					</span>
				</div>
				{head.outcome && outcome !== null ? (
					<>
						<blockquote className="outcome-words">
							{outcome.words}
							{outcome.cut && (
								<span className="lowv">
									{" "}
									… cut
									{most === undefined ? "" : ` at ${whole(most)} bytes`}
								</span>
							)}
						</blockquote>
						<p className="lowv about">
							The judge rates each run of this case against it, and an informed
							person is told it; a blind one never. It alone rules the case's
							verdicts: the judge's score, at least{" "}
							{entry.pass?.score ?? "the rule's"}; the facts that differ are not
							counted.
						</p>
					</>
				) : (
					<p className="lowv about">
						No <span className="v">{file}.outcome.md</span>: its verdicts are
						the eval's rule's, {passWords(entry)}.
					</p>
				)}
			</div>
			<div className="kv-grid">
				<span className="label">history</span>
				<span>
					{file}.history.json
					{history === null
						? " · not recorded yet"
						: ` · ${history.count} facts · ${sizeWords(history.bytes)}`}
				</span>
				<span className="label">recorded</span>
				<span>
					{history?.by !== undefined
						? `from ${history.id} · by ${history.by}`
						: head.name === "recorded"
							? "by the eval's first run"
							: history === null
								? "not yet"
								: `from ${history.id} · nobody recorded`}
				</span>
				<span className="label">ends</span>
				<span className={fromFailure(head) ? "r clamp" : "clamp"}>
					{last === null
						? "—"
						: `seq ${last.seq}, ${kindWords(last)}${fromFailure(head) ? ` · ${factSays(last) ?? history?.state}` : ""}`}
				</span>
				<span className="label">cells</span>
				{standing.tone === "unaccepted" ? (
					<span>
						<span className="am">no accepted result</span>:{" "}
						{drawsAct("run-eval") && (
							<>
								<kbd>R</kbd> runs a cell;{" "}
							</>
						)}
						<span className="v">pnpm evals</span> runs every case
					</span>
				) : (
					<span>{standing.words.replace(" pass", " committed pass")}</span>
				)}
			</div>
		</>
	);
}

function History({
	entry,
	head,
	folded,
	kept,
	read,
	c,
	holding,
	shown,
	column,
	pane,
	last,
	fact,
	choose,
	most,
}: {
	entry: EvalRead;
	head: EvalCaseRead | undefined;
	folded: boolean;
	most: number | undefined;
	kept: Kept | undefined;
	read: Extract<EvalRead["history"]["read"], { readonly facts: unknown }>;
	c: Cell | undefined;
	holding: Holding | undefined;
	shown: Shown | undefined;
	column: Column | undefined;
	pane: ReplayedPane;
	last: number | null;
	fact: number;
	choose: (at: number) => void;
}) {
	const rows = rowsOf(read.facts, pane.kind === "facts" ? pane.facts : []);
	const marks = marksOf(entry, head?.name, c, shown);
	const replayedMarks =
		pane.kind === "facts"
			? replayedMarksOf(c, shown, last)
			: new Map<number, readonly Mark[]>();
	const slots = (seq: number) =>
		slotsOf(marks.get(seq) ?? [], replayedMarks.get(seq) ?? []);
	const differing = new Set((shown?.differing ?? []).map((d) => d.seq));
	const first = read.facts[0];
	const t0 = first === undefined ? 0 : Date.parse(first.recordedAt);
	const ran =
		column?.kind === "run" ? Date.parse(column.run.started) : Number.NaN;
	const row: FactRow | undefined = rows[fact];
	const says =
		row === undefined
			? undefined
			: replayedSays(row.seq, shown, pane, row.replayed);
	const cuts =
		row === undefined ? [] : pointsCuttingAt(entry, c?.case, row.seq);
	const recordedOf = [
		`case ${entry.history.case}`,
		keyOf(read.id, entry.flow),
		`${read.count} facts${read.others > 0 ? ` · ${read.others} of the entities it read` : ""}`,
	] as const;
	const answered =
		row === undefined || kept === undefined
			? undefined
			: answeredWords(kept, row.seq);
	const source =
		column === undefined || c === undefined
			? c === undefined && head !== undefined
				? `a cell of ${head.name}, then a run`
				: ""
			: holding?.kind === "empty" && column.kind === "run"
				? "this run did not run this cell"
				: `${column.kind === "committed" ? "the committed result" : `run ${column.n}`} · ${c.case} · ${c.point} · ${c.change}`;
	return (
		<div className="hist">
			<div className="hist-col">
				<div className="side-label label">
					Recorded
					<span
						className="lowv recorded-of"
						title={[recordedOf[0], read.id, recordedOf[2]].join(" · ")}
					>
						<span>{`${recordedOf[0]} · `}</span>
						<span className="id">
							<bdi>{recordedOf[1]}</bdi>
						</span>
						<span className="count">{` · ${recordedOf[2]}`}</span>
					</span>
				</div>
				{FACT_HEADS}
				{rows.map((x, i) => (
					<div key={x.seq}>
						<FactLine
							fact={x.recorded}
							seq={x.seq}
							t0={t0}
							differs={false}
							selected={i === fact}
							choose={() => choose(i)}
						/>
						<Lines own={marks.get(x.seq) ?? []} slots={slots(x.seq)} />
					</div>
				))}
				{read.next !== null && (
					<div className="note-line">↓ past the last, the facts after</div>
				)}
			</div>
			<div className="hist-col">
				<div className="side-label label">
					Replayed
					<span className="lowv">{source}</span>
				</div>
				{pane.kind === "facts" && shown !== undefined ? (
					<>
						{FACT_HEADS}
						{rows.map((x, i) => {
							const copied = x.seq <= shown.cutAt;
							return (
								<div key={x.seq}>
									<FactLine
										fact={copied ? x.recorded : x.replayed}
										seq={x.seq}
										t0={copied ? t0 : ran}
										differs={!copied && differing.has(x.seq)}
										selected={i === fact}
										choose={() => choose(i)}
									/>
									<Lines
										own={replayedMarks.get(x.seq) ?? []}
										slots={slots(x.seq)}
									/>
								</div>
							);
						})}
					</>
				) : c === undefined && head !== undefined ? (
					<div className="note-line">
						{folded ? (
							<>
								<kbd>space</kbd> unfolds <span className="v">{head.name}</span>,
								then <kbd>↓</kbd> a cell
							</>
						) : (
							<>
								<kbd>↓</kbd> a cell of <span className="v">{head.name}</span>
							</>
						)}
						: its run forward is drawn here beside the recording, fact by fact.
					</div>
				) : pane.kind === "line" ? (
					<>
						<div className="note-line">{pane.line}</div>
						{pane.pairs &&
							(shown === undefined || shown.differing.length === 0 ? (
								<div className="note-line">no fact differs</div>
							) : (
								shown.differing.map((d) => (
									<div className="row diff-cols" key={d.seq}>
										<span className="num">{d.seq} ≠</span>
										<span>{d.recorded ?? "none"}</span>
										<span className="r">{d.replayed ?? "none"}</span>
									</div>
								))
							))}
					</>
				) : null}
			</div>
			<div className="hist-col eval-fact">
				{c === undefined && head !== undefined ? (
					<CasePane entry={entry} head={head} folded={folded} most={most} />
				) : (
					factPane()
				)}
			</div>
		</div>
	);

	function factPane() {
		const told = row?.recorded ?? row?.replayed;
		return (
			<>
				<div className="side-label label">
					{row === undefined ? "Fact" : `Fact ${row.seq}`}
					<span className="lowv">
						{told === undefined ? "" : kindWords(told)} · <kbd>]</kbd>{" "}
						<kbd>[</kbd>
					</span>
				</div>
				{row !== undefined && (
					<div className="kv-grid">
						<span className="label">recorded</span>
						<span className="clamp">
							{row.recorded === undefined
								? "none"
								: (factSays(row.recorded) ?? kindWords(row.recorded))}
						</span>
						<span className="label">replayed</span>
						<span className={says?.differs ? "r clamp" : "clamp"}>
							{says?.words}
						</span>
						{answered !== undefined && (
							<>
								<span className="label">answered by</span>
								<span>{answered}</span>
							</>
						)}
						<span className="label">run from here</span>
						<span className={cuts.length === 0 ? "lowv" : ""}>
							{cuts.length === 0 ? (
								"no point is declared here"
							) : (
								<>
									{cuts.join(", ")} {cuts.length === 1 ? "is" : "are"} declared
									here
									{drawsAct("run-eval") && (
										<>
											: <kbd>R</kbd> runs {cuts[0]}
										</>
									)}
								</>
							)}
						</span>
					</div>
				)}
				{shown !== undefined && c !== undefined && (
					<div className="sect">
						<div className="kv-head cell-label">
							<span className="label">This cell</span>
							<span className="lowv">
								{c.case} · {c.point}
							</span>
						</div>
						<div className="cell-verdict">
							<span className={shown.verdict === "pass" ? "b" : "r"}>
								{shown.verdict} · score {shown.score}
							</span>{" "}
							<ByOutcome shown={shown} />
							<div className="lowv ruled">
								ruled by {ruledWords(entry, shown)}
							</div>
						</div>
						<div className="kv-grid">
							<span className="label">person</span>
							<span>
								{column?.kind === "committed"
									? shown.person === undefined
										? "the committed result keeps none"
										: personIs(shown.person)
									: kept === undefined
										? "—"
										: personWords(kept)}
							</span>
						</div>
						<Spent shown={shown} />
						<div className="kv-grid">
							{column?.kind === "run" && (
								<>
									<span className="label">file</span>
									<span className="lowv">{column.run.file}</span>
								</>
							)}
							{column?.kind === "run" && column.run.differs !== undefined && (
								<>
									<span className="label">differs</span>
									<span className="am">{column.run.differs}</span>
								</>
							)}
						</div>
					</div>
				)}
			</>
		);
	}
}

function Spent({ shown }: { shown: Shown }) {
	const { recorded, replayed, person, judge } = shown.spend;
	const rows = [
		["recorded", recorded],
		["system agent", replayed],
		["person", person],
		["judge", judge],
	] as const;
	const figure = (n: number, part: Shown["spend"]["judge"], f: string) =>
		part.calls === 0 && n === 0 ? "–" : f;
	return (
		<div className="spent">
			<span className="label">spent</span>
			<span className="label num">cr</span>
			<span className="label num">in</span>
			<span className="label num">out</span>
			{rows.map(([name, part]) => (
				<Fragment key={name}>
					<span className="dimv">{name}</span>
					<span className="num">
						{figure(part.credits, part, credits(part.credits))}
					</span>
					<span className="num">
						{figure(part.input, part, whole(part.input))}
					</span>
					<span className="num">
						{figure(part.output, part, whole(part.output))}
					</span>
				</Fragment>
			))}
		</div>
	);
}

type Kept = Extract<
	NonNullable<EvalRead["replayed"]>["read"],
	{ readonly kept: true }
>;

export function EvalsScreen() {
	const where = useWhere();
	const changes = useEvents().changes + useEvalsTold();
	const { toast, say } = useToast();
	const openFile = useOpenFile(where, say);
	const asking = useAsking({ where });
	const navigate = useNavigate();
	const { eval: named } = useParams();
	const list = useRead<EvalsRead>(where, changes, ["evals"]);
	const evals = readOf(list)?.evals ?? [];
	const at = Math.max(
		0,
		evals.findIndex((e) => e.name === named),
	);
	const chosen = evals[at];
	const [focus, setFocus] = useState<Focus>(
		named === undefined ? "list" : "grid",
	);
	const [row, setRow] = useState(0);
	const [col, setCol] = useState(0);
	const [fact, setFact] = useState(0);
	const [befores, setBefores] = useState<readonly string[]>([]);
	const [afters, setAfters] = useState<readonly number[]>([]);
	const name = chosen?.name;
	const [folds, setFolds] = useState<ReadonlyMap<string, ReadonlySet<string>>>(
		new Map(),
	);
	const unfolded =
		chosen === undefined ? new Set<string>() : unfoldedOf(folds, chosen);
	const [shownFor, setShownFor] = useState(name);
	if (shownFor !== name) {
		setShownFor(name);
		setRow(chosen?.cases.length === 1 && unfolded.size === 1 ? 1 : 0);
		setCol(0);
		setFact(0);
		setBefores([]);
		setAfters([]);
	}
	const runs = useRead<EvalRunsRead | null>(
		where,
		changes,
		name === undefined ? undefined : ["evalRuns"],
		queryOf({ name, before: befores.at(-1), limit: String(EVAL_RUNS_A_PAGE) }),
	);
	const page = readOf(runs) ?? undefined;
	const tableRows: TableRow[] =
		chosen === undefined ? [] : tableRowsOf(chosen, unfolded);
	const columns = columnsOf(
		page?.rows ?? [],
		befores.length * EVAL_RUNS_A_PAGE,
	);
	const chosenRow = tableRows[Math.min(row, Math.max(0, tableRows.length - 1))];
	const c = chosenRow?.kind === "cell" ? chosenRow.cell : undefined;
	const caseName =
		chosenRow?.kind === "head" ? chosenRow.head.name : chosenRow?.cell.case;
	const caseHead = chosen?.cases.find((k) => k.name === caseName);
	const column = columns[Math.min(col, columns.length - 1)];
	const holding =
		chosen === undefined || c === undefined || column === undefined
			? undefined
			: holdingOf(chosen, c, column);
	const shown = holding?.kind === "result" ? holding.shown : undefined;
	const replaying =
		column?.kind === "run" && holding?.kind === "result"
			? column.run.file
			: undefined;
	const paging = `${caseName ?? ""} ${replaying ?? ""}`;
	const [pagedFor, setPagedFor] = useState(paging);
	if (pagedFor !== paging) {
		setPagedFor(paging);
		if (afters.length > 0) {
			setAfters([]);
			setFact(0);
		}
	}
	const one = useRead<EvalRead | null>(
		where,
		changes,
		name === undefined ? undefined : ["eval"],
		queryOf({
			name,
			case: caseName,
			after: afters.at(-1)?.toString(),
			run: replaying,
		}),
	);
	const [held, setHeld] = useState<EvalRead | undefined>(undefined);
	const answered = readOf(one) ?? undefined;
	if (answered !== undefined && answered !== held) setHeld(answered);
	const entry =
		answered ?? (held !== undefined && held.name === name ? held : undefined);
	const recorded = entry?.history.read ?? undefined;
	const history =
		typeof recorded === "object" && "facts" in recorded ? recorded : undefined;
	const pane = replayedPaneOf(column, holding, entry?.replayed);
	const rows = rowsOf(
		history?.facts ?? [],
		pane.kind === "facts" ? pane.facts : [],
	);
	const headOpen =
		chosenRow?.kind === "head" && unfolded.has(chosenRow.head.name);
	useEffect(() => {
		const grid = document.querySelector(".grid-results");
		const at = grid?.querySelectorAll(".gr-row:not(.head)")[row];
		const group = at?.closest(".case-group");
		const head = group?.querySelector(".case-head");
		if (grid && at && group && head) {
			const heads =
				grid.querySelector(".gr-row.head")?.getBoundingClientRect().height ?? 0;
			const g = grid.getBoundingClientRect();
			const top = group.getBoundingClientRect().top;
			const tall = head.getBoundingClientRect().height;
			const shown = top >= g.top + heads && top + tall <= g.bottom;
			if (at !== head || headOpen || !shown)
				grid.scrollTop += top - g.top - heads;
			const r = at.getBoundingClientRect();
			if (at !== head && r.bottom > g.bottom)
				grid.scrollTop += r.top - g.top - heads - tall;
			at.children[col + 1]?.scrollIntoView({
				block: "nearest",
				inline: "nearest",
			});
			const stuck = [...grid.querySelectorAll(".case-group")].find((each) => {
				const b = each.getBoundingClientRect();
				return b.top < g.top + heads && b.bottom > g.top + heads;
			});
			const under = stuck?.querySelector(".case-head")?.getBoundingClientRect();
			const half = [
				...(stuck?.querySelectorAll(".gr-row:not(.case-head)") ?? []),
			].find((each) => {
				const b = each.getBoundingClientRect();
				return under && b.top < under.bottom - 1 && b.bottom > under.bottom + 1;
			});
			if (under && half) {
				const b = half.getBoundingClientRect();
				const down = b.bottom - under.bottom;
				const up = under.bottom - b.top;
				if (
					half !== at &&
					grid.scrollTop + down <= grid.scrollHeight - grid.clientHeight
				)
					grid.scrollTop += down;
				else if (at.getBoundingClientRect().bottom + up <= g.bottom)
					grid.scrollTop -= up;
			}
		}
		for (const list of document.querySelectorAll(".hist-col"))
			list
				.querySelectorAll("button.eval-facts")
				[fact]?.scrollIntoView({ block: "nearest" });
	}, [row, col, fact, headOpen]);

	const show = (k: number) => {
		const e = evals[k];
		if (e !== undefined)
			navigate(evalAddress(where, e.name), { replace: true });
	};
	const moveFact = (by: number) => {
		const to = fact + by;
		if (to >= rows.length && history?.next != null) {
			setAfters((a) => [...a, history.next as number]);
			setFact(0);
		} else if (to < 0 && afters.length > 0) {
			setAfters((a) => a.slice(0, -1));
			setFact(0);
		} else setFact(Math.max(0, Math.min(rows.length - 1, to)));
	};
	const acts: Partial<Record<ActOn<"evals">, (press: string) => void>> = {
		"eval-up": () => {
			if (focus === "list") show(Math.max(0, at - 1));
			else if (focus === "grid") setRow((r) => Math.max(0, r - 1));
			else moveFact(-1);
		},
		"eval-down": () => {
			if (focus === "list") show(Math.min(evals.length - 1, at + 1));
			else if (focus === "grid")
				setRow((r) => Math.min(Math.max(0, tableRows.length - 1), r + 1));
			else moveFact(1);
		},
		"run-left": () => {
			if (focus === "list") return;
			if (col > 0) setCol(col - 1);
			else if (befores.length > 0) {
				setBefores((b) => b.slice(0, -1));
				setCol(0);
			} else setFocus("list");
		},
		"run-right": () => {
			if (focus === "list") {
				show(at);
				setFocus("grid");
			} else if (col < columns.length - 1) setCol(col + 1);
			else if (page?.next != null) {
				setBefores((b) => [...b, page.next as string]);
				setCol(1);
			}
		},
		"open-eval": () => {
			if (focus === "list") {
				show(at);
				setFocus("grid");
			} else setFocus("history");
		},
		"eval-fact": (press) => {
			setFocus("history");
			moveFact(press === "[" ? -1 : 1);
		},
		"eval-back": () => setFocus(focus === "history" ? "grid" : "list"),
		"fold-case": () => {
			if (chosen === undefined || caseName === undefined) return;
			const next = new Set(unfolded);
			if (next.has(caseName)) next.delete(caseName);
			else next.add(caseName);
			setFolds(new Map(folds).set(chosen.name, next));
			setRow(
				Math.max(
					0,
					tableRowsOf(chosen, next).findIndex(
						(x) => x.kind === "head" && x.head.name === caseName,
					),
				),
			);
			setFocus("grid");
		},
		"run-eval": () => {
			if (chosen === undefined) return;
			if (c === undefined)
				return asking.notTaken(
					caseName === undefined
						? "R runs a cell: choose one (↓)"
						: `R runs a cell, not a case: choose a cell of ${caseName} (${unfolded.has(caseName) ? "↓" : "space, then ↓"})`,
				);
			const historyFile = `cases/${c.case}.history.json`;
			const f = focus === "history" ? rows[fact] : undefined;
			if (f === undefined) return asking.askRun(chosen, c, historyFile);
			const [point] = pointsCuttingAt(chosen, c.case, f.seq);
			const declared = chosen.points?.find((p) => p.name === point);
			if (declared === undefined)
				return asking.notTaken(
					`no point is declared at fact ${f.seq}: an eval runs from its declared points alone (${pointsWords(chosen)})`,
				);
			asking.askRun(
				chosen,
				{
					case: c.case,
					point: declared.name,
					...(declared.until === undefined ? {} : { until: declared.until }),
					change: c.change,
				},
				historyFile,
			);
		},
		"accept-run": () => {
			if (chosen === undefined) return;
			asking.askAccept(
				chosen,
				column?.kind === "run" ? column.run : undefined,
				columns.length > 1,
			);
		},
		"stop-run": () => asking.askStop(),
	};
	useActs({
		...acts,
		...asking.keys,
		"open-result": () =>
			chosen === undefined
				? say("choose an eval first")
				: openFile(chosen.resultFile),
	});

	const head =
		chosen === undefined ? null : (
			<section className="pane eval-head" aria-label="the eval chosen">
				<div className="eval-top">
					<span className="title-face v">{chosen.name}</span>
					<span>
						flow{" "}
						{drawsScreen("flows") ? (
							<Link className="lnk0" to={flowAddress(where, chosen.flow)}>
								{chosen.flow}
							</Link>
						) : (
							<span className="v">{chosen.flow}</span>
						)}
					</span>
					<button
						type="button"
						className="file-link"
						data-key={pressOf("open-result")}
						title={titleOf("open-result")}
						onClick={() => openFile(chosen.resultFile)}
					>
						{chosen.resultFile}
					</button>
					<span className="dimv">
						{chosen.cases.length} case
						{chosen.cases.length === 1 ? "" : "s"} ×{" "}
						{chosen.points?.length ?? 0} point
						{chosen.points?.length === 1 ? "" : "s"} ×{" "}
						{chosen.changes?.length ?? 0} change
						{chosen.changes?.length === 1 ? "" : "s"}
					</span>
					<span className="acts">
						{drawsAct("run-eval") && (
							<button
								type="button"
								className="press"
								onClick={() => acts["run-eval"]?.("R")}
							>
								<kbd>R</kbd> run this cell…
							</button>
						)}
						{drawsAct("accept-run") && (
							<button
								type="button"
								className="press"
								onClick={() => acts["accept-run"]?.("A")}
							>
								<kbd>A</kbd> accept this run…
							</button>
						)}
						{asking.going && (
							<button
								type="button"
								className="press"
								onClick={() => acts["stop-run"]?.("S")}
							>
								<kbd>S</kbd> stop this run…
							</button>
						)}
					</span>
				</div>
				{asking.asked !== undefined && (
					<div
						className={`eval-asked ${askedTone(asking.asked)}`}
						role="status"
					>
						{asking.asked.line}
					</div>
				)}
				{asking.untaken !== undefined && (
					<div className="eval-asked refused" role="status">
						{asking.untaken}
					</div>
				)}
			</section>
		);

	const nothingYet =
		chosen?.unaccepted === true &&
		runs.state !== "failed" &&
		(page?.rows.length ?? 0) === 0 &&
		(page?.unreadable.length ?? 0) === 0;

	return (
		<main className="screen evals-screen" aria-label="the evals">
			<section
				className={
					focus === "list" ? "pane evals-list focused" : "pane evals-list"
				}
				aria-label="the evals declared"
			>
				<div className="pane-head">
					<span className="title">Evals</span>
					<span className="meta">{evals.length}</span>
				</div>
				<div className="pane-body">
					{said(list, {
						reading: () => null,
						failed: (line) => <div className="note-line">{line}</div>,
						read: (read) =>
							read.evals.length === 0 ? (
								<div className="note-line">This project declares no eval.</div>
							) : null,
					})}
					{evals.map((e, k) => {
						const standing = standingOf(e);
						return (
							<button
								type="button"
								key={e.name}
								className={k === at ? "eval-row sel" : "eval-row"}
								aria-current={k === at ? "true" : undefined}
								onClick={() => {
									show(k);
									setFocus("grid");
								}}
							>
								<span className="nm">
									{e.name}
									<span className={`st ${standing.tone}`}>
										{standing.words}
									</span>
								</span>
								<span className="sub">flow {e.flow}</span>
								<span className="sub cases-line" title={casesWords(e)}>
									cases {casesWords(e)}
								</span>
								<span className="sub">points {pointsWords(e)}</span>
								<span className="sub">
									changes {e.changes?.join(", ") ?? "not read"} · passes on{" "}
									{passWords(e)}
								</span>
								<span className="sub">
									{committedWords(e, Date.now())}
									{DRAWS_MACHINE &&
										` · ${e.runFiles === 0 ? "no run" : `${e.runFiles} run${e.runFiles === 1 ? "" : "s"} here`}`}
								</span>
							</button>
						);
					})}
					<div className="note-line">
						The list is every <span className="v">*.eval.ts</span> the map
						reads, and each one's cases, the files of its{" "}
						<span className="v">cases/</span>. A run writes its file under{" "}
						<span className="v">
							{readOf(list)?.runs ?? ".psytogen/evals"}/
						</span>
						; nothing is committed until it is accepted.
					</div>
				</div>
			</section>
			{head}
			<section className="pane eval-body" aria-label="the eval's results">
				{chosen === undefined ? null : nothingYet ? (
					<div className="empty-state">
						<h2>No accepted result</h2>
						<p>
							<span className="v">{chosen.name}</span> runs a recorded history
							of <span className="v">{chosen.flow}</span> forward from{" "}
							{pointsWords(chosen)}, under{" "}
							{chosen.changes?.join(" and ") ?? "its changes"}, and passes on{" "}
							{passWords(chosen)}.
						</p>
						<p>
							It has no committed result and no run here:{" "}
							<span className="v">psytogen eval {chosen.name}</span> runs it
							{drawsAct("run-eval") && (
								<>
									, and <kbd>R</kbd> runs one cell, asking first
								</>
							)}
							. A run spends what its asks of a model cost.
						</p>
					</div>
				) : (
					<>
						<div className="eval-results">
							<div className="pane-head">
								<span className="title">Results</span>
								<span className="meta">
									{DRAWS_MACHINE ? (
										<>
											the committed result beside every run · <kbd>←</kbd>
											<kbd>→</kbd> a run
										</>
									) : (
										"the committed result"
									)}{" "}
									· <kbd>↑</kbd>
									<kbd>↓</kbd> a case or a cell · <kbd>space</kbd> folds a case
								</span>
							</div>
							<div
								className={
									focus === "grid" ? "grid-results focused" : "grid-results"
								}
							>
								<div className="gr-row head">
									<div className="gc lead">case · point · change</div>
									{columns.map((k) =>
										k.kind === "committed" ? (
											<div className="gc committed" key="committed">
												committed
												<span className="sub">
													{typeof chosen.committed === "object" &&
													chosen.committed !== null
														? commitWords(chosen, Date.now())
														: chosen.committed === "unreadable"
															? "unreadable"
															: "none"}
												</span>
											</div>
										) : (
											<div className="gc" key={k.run.file}>
												run {k.n}
												<span className="sub" title={k.run.file}>
													{clockOf(k.run.started)} ·{" "}
													{k.run.file.split("/").at(-1)}
												</span>
											</div>
										),
									)}
								</div>
								{chosen.cases.map((k) => (
									<div className="case-group" key={k.name}>
										{tableRows.map((x, r) =>
											x.kind === "head"
												? x.head.name === k.name && (
														<HeadRow
															key={k.name}
															e={chosen}
															head={k}
															columns={columns}
															chosen={r === row}
															col={col}
															folded={!unfolded.has(k.name)}
															choose={(n) => {
																setRow(r);
																setCol(n);
																setFocus("grid");
															}}
														/>
													)
												: x.cell.case === k.name && (
														<div
															className="gr-row"
															key={`${x.cell.point} ${x.cell.change}`}
														>
															<div className="gc lead">
																<span className="v">{x.cell.point}</span>
																{x.cell.until !== undefined && (
																	<span className="lowv">
																		{" "}
																		until {x.cell.until}
																	</span>
																)}
																<span className="sub lowv">
																	{x.cell.change}
																</span>
															</div>
															{columns.map((n, i) => (
																<ResultCell
																	key={
																		n.kind === "committed"
																			? "committed"
																			: n.run.file
																	}
																	holding={holdingOf(chosen, x.cell, n)}
																	committed={n.kind === "committed"}
																	selected={r === row && i === col}
																	choose={() => {
																		setRow(r);
																		setCol(i);
																		setFocus("grid");
																	}}
																/>
															))}
														</div>
													),
										)}
									</div>
								))}
								{chosen.refused !== null && (
									<div className="note-line">{chosen.refused}</div>
								)}
								{page?.next != null && (
									<div className="note-line">
										→ past the last run, the older runs
									</div>
								)}
								{said(runs, {
									reading: () => null,
									failed: (line) => <div className="note-line">{line}</div>,
									read: (read) =>
										read === null || read.unreadable.length === 0 ? null : (
											<div className="note-line">
												not a run, so not drawn: {read.unreadable.join(", ")}
											</div>
										),
								})}
							</div>
						</div>
						{entry !== undefined && history !== undefined ? (
							<History
								entry={entry}
								most={readOf(list)?.outcome.most}
								head={caseHead}
								folded={caseName === undefined || !unfolded.has(caseName)}
								kept={
									entry.replayed !== undefined &&
									typeof entry.replayed.read === "object" &&
									entry.replayed.read.kept &&
									column?.kind === "run" &&
									entry.replayed.run === column.run.file
										? entry.replayed.read
										: undefined
								}
								read={history}
								c={c}
								holding={holding}
								shown={shown}
								column={column}
								pane={pane}
								last={
									entry.replayed !== undefined &&
									typeof entry.replayed.read === "object" &&
									entry.replayed.read.kept
										? entry.replayed.read.last
										: null
								}
								fact={Math.min(fact, Math.max(0, rows.length - 1))}
								choose={(i) => {
									setFact(i);
									setFocus("history");
								}}
							/>
						) : (
							<div className="note-line">
								{entry === undefined
									? ""
									: recorded === "unreadable"
										? `${entry.history.file} cannot be read`
										: typeof recorded === "object" && "refused" in recorded
											? chosen?.refused?.includes(recorded.refused)
												? ""
												: `${entry.history.file} ${recorded.refused}`
											: `no recorded history: ${entry.history.file} is recorded by the eval's first run`}
							</div>
						)}
					</>
				)}
			</section>
			{asking.drawn}
			{toast}
		</main>
	);
}
