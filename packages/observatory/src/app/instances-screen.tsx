import {
	Fragment,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useNavigate, useParams } from "react-router";
import { type ActOn, KEYS } from "../frame.js";
import {
	type Answered,
	inner,
	type Reading,
	readOf,
	said,
} from "../reading.js";
import type {
	CountedRead,
	DatabaseRead,
	DueCountsRead,
	EndedCountsRead,
	FactRead,
	FlowCountsRead,
	FlowsRead,
	HeldCountsRead,
	InboxRead,
	InstancePageRead,
	InstanceRow,
	LatestRead,
	MessageRead,
	PageRead,
} from "../reads.js";
import { RULER_TICKS, rulerAt } from "../ruler.js";
import { useAsking } from "./act-dialog.js";
import { instanceAddress, queryOf, whereOf } from "./addresses.js";
import { useActs } from "./frame.js";
import {
	added,
	anyCounted,
	atOf,
	type Chosen,
	clockOf,
	countWords,
	type DueLine,
	deliveryWords,
	dueCountWords,
	dueIn,
	dueLineOf,
	dueWord,
	endedOf,
	factSays,
	factStep,
	factWords,
	flowCountsOf,
	heldLineOf,
	heldOf,
	idEnds,
	kindWords,
	LABELLED_WORDS,
	markOf,
	messageWords,
	pressedOf,
	type RailFlow,
	railOf,
	STATE_MARKS,
	span,
	stateOf,
	stripOf,
	stripWord,
	summed,
	trackOf,
} from "./instances.js";
import { useInstancesView } from "./instances-view.js";
import { useEvents, useJournal, useRead, useWhere } from "./served.js";
import { useToast } from "./toast.js";
import { place } from "./worktrees.js";

const SIDE_MOST = "20";

const TICK = 1000;
const GLIDE = `${TICK}ms`;
const GLIDES = `${GLIDE}, ${GLIDE}, 0s`;
const SHOWN_AFTER = `0s, 0s, ${GLIDE}`;

export function useNow(still: boolean, skew = 0): number {
	const [now, setNow] = useState(() => Date.now() + skew);
	useEffect(() => {
		if (still) return;
		setNow(Date.now() + skew);
		const timer = window.setInterval(() => setNow(Date.now() + skew), TICK);
		return () => window.clearInterval(timer);
	}, [still, skew]);
	return now;
}

export const stateClass = (state: string) => `st st-${state}`;

export function InstancesScreen() {
	const { project = "" } = useParams();
	const where = useMemo(() => whereOf(project), [project]);
	const watched = useWhere();
	const navigate = useNavigate();
	const { changes } = useEvents();
	const journal = useJournal();
	const [paused, setPaused] = useState<number | undefined>(undefined);
	const [resumed, setResumed] = useState(0);
	const tick = paused ?? changes + journal + resumed;
	const [skew, setSkew] = useState(0);
	const now = useNow(paused !== undefined, skew);
	const database = useRead<DatabaseRead>(where, tick, ["database"]);
	const status = readOf(database);
	const answering = status?.database === "answering";
	const {
		view: { chosen, flow, holds, befores, afters, pick, latest: shows, party },
		setChosen,
		setFlow,
		setHolds,
		setBefores,
		setAfters,
		setPick,
		setLatest,
		setParty,
	} = useInstancesView();
	const [naming, setNaming] = useState<string | undefined>(undefined);
	const { toast, say } = useToast();
	const asking = useAsking({
		where,
		database: status,
		say,
		again: () => setResumed((n) => n + 1),
	});
	const asks = answering ? tick : -1;
	const counted = inner(
		useRead<Answered<FlowCountsRead>>(
			where,
			asks,
			["flowCounts"],
			queryOf({ after: afters.at(-1)?.after }),
		),
	);
	const everyEnded = inner(
		useRead<Answered<EndedCountsRead>>(where, asks, ["endedCount"]),
	);
	const ended = endedOf(chosen);
	const listsEnded = ended !== undefined;
	const ownEnded = flow !== undefined && listsEnded && ended !== "every";
	const reason = heldOf(chosen);
	const everyHeld = inner(
		useRead<Answered<HeldCountsRead>>(where, asks, ["heldCounts"]),
	);
	const ownHeld = flow !== undefined && reason !== undefined;
	const flowHeld = inner(
		useRead<Answered<HeldCountsRead>>(
			where,
			ownHeld ? asks : -1,
			["heldCounts"],
			ownHeld ? queryOf({ flow }) : "",
		),
	);
	const flowEnded = inner(
		useRead<Answered<EndedCountsRead>>(
			where,
			ownEnded ? asks : -1,
			["endedCount"],
			ownEnded ? queryOf({ flow }) : "",
		),
	);
	const page = inner(
		useRead<Answered<PageRead<InstanceRow>>>(
			where,
			asks,
			[listsEnded ? "endedPage" : "statePage"],
			queryOf({
				state: listsEnded
					? ended === "every"
						? undefined
						: ended
					: stateOf(chosen),
				reason,
				flow,
				before: befores.at(-1),
			}),
		),
	);
	const coming = inner(
		useRead<Answered<PageRead<InstanceRow>>>(where, asks, ["comingUp"]),
	);
	const dueCounts = inner(
		useRead<Answered<DueCountsRead>>(where, asks, ["dueCounts"]),
	);
	const cut = readOf(dueCounts)?.at;
	useEffect(() => {
		if (cut !== undefined) setSkew(Date.parse(cut) - Date.now());
	}, [cut]);
	const messages = shows === "messages";
	const latest = inner(
		useRead<Answered<PageRead<LatestRead>>>(
			where,
			messages ? -1 : asks,
			["latestFacts"],
			queryOf({ limit: SIDE_MOST }),
		),
	);
	const inbox = inner(
		useRead<Answered<InboxRead>>(
			where,
			messages && party !== undefined ? asks : -1,
			["inbox"],
			queryOf({ party, limit: SIDE_MOST }),
		),
	);
	const everyInbox = inner(
		useRead<Answered<PageRead<MessageRead>>>(
			where,
			messages && party === undefined ? asks : -1,
			["inbox"],
			queryOf({ limit: SIDE_MOST }),
		),
	);
	const toParty = (to: string | undefined) => {
		setParty(to);
		setLatest("messages");
	};
	const mapped = useRead<FlowsRead>(where, changes, ["flows"]);
	const railPage = readOf(counted);
	const endedEvery = readOf(everyEnded);
	const endedAll = endedEvery && summed(endedEvery);
	const rail = railOf(railPage, endedAll);
	const flows = rail.map((r) => r.flow);
	const railNext = railPage?.next ?? null;
	const railListed = {
		count: (afters.at(-1)?.listed ?? 0) + (railPage?.flows.length ?? 0),
		more: railNext !== null,
	};
	const [railTo, setRailTo] = useState<"first" | "last" | undefined>(undefined);
	useEffect(() => {
		if (railTo === undefined || railPage === undefined) return;
		setRailTo(undefined);
		const to = railTo === "first" ? railPage.flows[0] : railPage.flows.at(-1);
		setFlow(to?.flow);
		setBefores([]);
		setPick({ id: undefined, at: 0 });
	}, [railTo, railPage, setFlow, setBefores, setPick]);
	const railShown = flows.includes(flow) ? (flow ?? "") : undefined;
	useEffect(() => {
		if (railShown === undefined) return;
		document
			.querySelector(".run-flows .run-flow.sel")
			?.scrollIntoView({ block: "nearest" });
	}, [railShown]);
	const rows = readOf(page)?.rows ?? [];
	const next = readOf(page)?.next ?? null;
	const found = rows.findIndex((r) => r.id === pick.id);
	const at = found >= 0 ? found : Math.min(pick.at, rows.length - 1);
	const row = rows[at];
	const shown = row?.id;
	const end = listsEnded ? row?.life.end : undefined;
	const ending = inner(
		useRead<Answered<InstancePageRead | null>>(
			where,
			end === undefined ? -1 : asks,
			["instance"],
			queryOf({
				id: row?.id,
				before: end === undefined ? undefined : String(end.seq + 1),
				limit: "1",
			}),
		),
	);
	const line = dueLineOf(readOf(coming)?.rows ?? [], readOf(dueCounts), now);
	const [dueAt, setDueAt] = useState(0);
	const labelAt = Math.min(dueAt, line.marks.length - 1);

	useEffect(() => {
		if (shown === undefined) return;
		if (pick.id !== shown) setPick({ id: shown, at });
		document
			.querySelector(".run-table .row.sel")
			?.scrollIntoView({ block: "nearest" });
	}, [shown, at, pick.id, setPick]);
	const open = (id: string) => navigate(instanceAddress(watched, id));

	const choose = (state: Chosen) => {
		setChosen(state);
		setBefores([]);
		setPick({ id: undefined, at: 0 });
	};
	const chooseFlow = (name: string | undefined) => {
		setFlow(name);
		setBefores([]);
		setPick({ id: undefined, at: 0 });
	};
	const move = (by: number) => {
		if (holds === "flows") {
			const to = Math.max(0, flows.indexOf(flow)) + by;
			if (to >= flows.length && flows.length > 0 && railNext !== null) {
				setAfters((a) => [...a, { after: railNext, listed: railListed.count }]);
				setRailTo("first");
			} else if (to < 0 && afters.length > 0) {
				setAfters((a) => a.slice(0, -1));
				setRailTo("last");
			} else if (to >= 0 && to < flows.length) chooseFlow(flows[to]);
			return;
		}
		if (holds === "coming") {
			setDueAt(Math.max(0, Math.min(line.marks.length - 1, labelAt + by)));
			return;
		}
		const to = at + by;
		if (to >= rows.length && next !== null) {
			setBefores((b) => [...b, next]);
			setPick({ id: undefined, at: 0 });
		} else if (to < 0 && befores.length > 0) {
			setBefores((b) => b.slice(0, -1));
			setPick({ id: undefined, at: Number.MAX_SAFE_INTEGER });
		} else if (rows[to] !== undefined) {
			setPick({ id: rows[to]?.id, at: to });
		}
	};
	const acts: Record<ActOn<"instances">, (press: string) => void> = {
		"instance-up": () => move(-1),
		"instance-down": () => move(1),
		state: (press) => {
			const state = pressedOf(Number(press), chosen);
			if (state !== undefined) choose(state);
		},
		failed: () => choose("failed"),
		"flows-rail": () =>
			setHolds((was) => (was === "flows" ? "instances" : "flows")),
		"coming-up": () =>
			setHolds((was) => (was === "coming" ? "instances" : "coming")),
		"to-list": () => {
			setHolds("instances");
			if (document.activeElement instanceof HTMLElement)
				document.activeElement.blur();
		},
		"open-instance": () => {
			const labelled = line.marks[labelAt]?.row.id;
			if (holds === "coming") {
				if (labelled !== undefined) open(labelled);
			} else if (row !== undefined) open(row.id);
		},
		"copy-id": () => {
			if (row === undefined) return;
			navigator.clipboard?.writeText(row.id).then(
				() => say(`copied ${row.id}`),
				() => say("the id could not be copied"),
			);
		},
		pause: () => {
			if (paused === undefined) return setPaused(tick);
			setPaused(undefined);
			setResumed((n) => n + 1);
		},
		"latest-messages": () => setLatest(messages ? "facts" : "messages"),
		"find-party": () => setNaming(""),
		"end-instance": () => asking.ask("end", row),
		"resume-instance": () => asking.ask("resume", row),
	};
	useActs({ ...acts, ...asking.keys }, [
		...(row?.acts.includes("resume") === true
			? []
			: ["resume-instance" as const]),
		...(row?.acts.includes("end") === true ? [] : ["end-instance" as const]),
	]);

	if (!answering) {
		return (
			<main
				className="screen instances-screen run-away"
				aria-label="the instances"
			>
				<section className="pane">
					<div className="pane-head">
						<span className="title">Instances</span>
						<span className="meta">read from the project's database</span>
					</div>
					{awayLines(database)}
				</section>
			</main>
		);
	}

	const strip = stripOf(railPage?.every.open, endedEvery, endedAll);
	const onRail =
		flow === undefined || railPage === undefined
			? undefined
			: afters.length === 0
				? flowCountsOf(railPage, flow)
				: railPage.flows.find((f) => f.flow === flow);
	const ofFlow =
		flow === undefined
			? strip
			: stripOf(onRail?.open, readOf(flowEnded), onRail?.ended);
	const known = readOf(mapped)?.flows ?? [];
	const heldLine = heldLineOf(readOf(everyHeld), chosen);
	const listed =
		ofFlow.places.find((p) => p.chosen === chosen) ??
		ofFlow.ended.find((p) => p.chosen === chosen) ??
		heldLineOf(
			readOf(flow === undefined ? everyHeld : flowHeld),
			chosen,
		)?.reasons.find((p) => p.chosen === chosen);
	return (
		<main className="screen instances-screen" aria-label="the instances">
			<section
				className={
					holds === "flows" ? "pane run-flows focused" : "pane run-flows"
				}
				aria-label="the flows"
			>
				<div className="pane-head">
					<span className="title" data-key="f">
						Flows
					</span>
					<span className="meta">
						{afters.length > 0 && `page ${afters.length + 1} `}
						<kbd>f</kbd>
					</span>
				</div>
				<div className="pane-body">
					{failedLine(counted)}
					{rail.map((r) => (
						<RailRow
							key={r.flow ?? ""}
							rail={r}
							row={known.find((f) => f.name === r.flow)}
							flows={railListed}
							chosen={r.flow === flow}
							choose={() => chooseFlow(r.flow)}
						/>
					))}
					{railNext !== null && (
						<div className="note-line">
							more flows on the next page: ↓ past the last flow
						</div>
					)}
					{railPage?.flows.length === 0 && afters.length > 0 && (
						<div className="note-line">
							no flow on this page: ↑ the page before
						</div>
					)}
				</div>
			</section>
			<div className="run-mid">
				<div className="run-strip">
					{strip.places.map((t, i) => (
						<button
							type="button"
							key={t.chosen}
							className={`pane tally ${stateClass(t.chosen)}`}
							aria-pressed={
								t.chosen === chosen ||
								(t.chosen === "over" && listsEnded) ||
								(t.chosen === "held" && reason !== undefined)
							}
							data-key={String(i)}
							onClick={() => choose(t.chosen)}
						>
							<kbd>{i}</kbd>
							{t.chosen !== "every" && (
								<Mark state={t.chosen === "over" ? "completed" : t.chosen} />
							)}
							<span className="label">{stripWord(t.chosen)}</span>
							<span className="tally-n">{t.count}</span>
						</button>
					))}
					<div className="ended-line">
						<span className="lowv">over:</span>
						{strip.ended.map((t, i) => (
							<Fragment key={t.chosen}>
								{i > 0 && <span className="lowv"> · </span>}
								<button
									type="button"
									className={`ended-choice${STATE_MARKS[t.chosen].needs ? " needs" : ""}`}
									aria-pressed={t.chosen === chosen}
									onClick={() => choose(t.chosen)}
								>
									{t.chosen === "failed" && (
										<kbd className="ended-key">
											{KEYS.find((k) => k.act === "failed")?.press[0]}
										</kbd>
									)}
									<Mark state={t.chosen} />
									<span className="v ended-n">{t.count}</span> {t.chosen}
								</button>
							</Fragment>
						))}
					</div>
					{heldLine !== undefined && (
						<div className="ended-line held-line">
							<span className="lowv">held:</span>
							{heldLine.reasons.length === 0 && heldLine.none === undefined && (
								<span className="lowv"> none</span>
							)}
							{heldLine.reasons.map((t, i) => (
								<Fragment key={t.chosen}>
									{i > 0 && <span className="lowv"> · </span>}
									<button
										type="button"
										className="ended-choice needs"
										aria-pressed={t.chosen === chosen}
										onClick={() => choose(t.chosen)}
									>
										<Mark state="held" />
										<span className="v ended-n">{t.count}</span> {t.reason}
									</button>
								</Fragment>
							))}
							{heldLine.none !== undefined && (
								<span className="lowv">
									{heldLine.reasons.length > 0 && " · "}
									no reason {heldLine.none}
								</span>
							)}
						</div>
					)}
					{flow !== undefined && (
						<div className="strip-of">
							the counts above are every flow's; {flow}'s own are in the flows
							on the left
						</div>
					)}
				</div>
				<section
					className={
						holds === "instances" ? "pane run-table focused" : "pane run-table"
					}
					aria-label="the list of instances"
				>
					<div className="pane-head">
						<span className="title">Instances</span>
						<span className="meta">
							<span className="v">
								{listed?.count} {stripWord(chosen)}
								{flow === undefined ? "" : ` · ${flow}`}
							</span>{" "}
							· {listsEnded ? "newest first" : "needs you first, then by due"}
							{befores.length > 0 && ` · page ${befores.length + 1}`}
							{paused !== undefined && " · paused"}
						</span>
					</div>
					{said(page, {
						reading: () => <div className="note-line">reading…</div>,
						failed: (line) => <div className="note-line">{line}</div>,
						read: (read) =>
							read.rows.length === 0 ? (
								<div className="note-line">
									No instance is {stripWord(chosen)}
									{flow !== undefined ? ` of ${flow}` : ""}.
								</div>
							) : null,
					})}
					{rows.length > 0 && (
						<div className="pane-body">
							<div className="row head run-cols">
								<span />
								<span>id</span>
								<span>flow</span>
								<span>state</span>
								<span>at</span>
								<span>by</span>
								<span className="num">started</span>
								<span className="num">head</span>
								<span className="num">inbox</span>
								<span className="num">{listsEnded ? "over" : "due"}</span>
							</div>
							{rows.map((r, i) => (
								<button
									type="button"
									key={r.id}
									className={`row run-cols k-${r.state}${i === at ? " sel" : ""}`}
									aria-current={i === at ? "true" : undefined}
									onClick={() => {
										setHolds("instances");
										setPick({ id: r.id, at: i });
									}}
									onDoubleClick={() => open(r.id)}
								>
									<Mark state={r.state} />
									<span className="v">
										{r.id}
										{r.segment > 1 && (
											<span className="lowv"> · segment {r.segment}</span>
										)}
									</span>
									<span className="dimv">{r.flow}</span>
									<span className={stateClass(r.state)}>{r.state}</span>
									<span>
										{atOf(r) !== "" ? (
											<>
												<span className="lowv">{atMark(r.state)} </span>
												{atOf(r)}
											</>
										) : (
											listsEnded && <span className="lowv">–</span>
										)}
									</span>
									<span className="dimv">{r.by ?? "–"}</span>
									<span className="num dimv">
										{span(now - Date.parse(r.startedAt))}
									</span>
									<span className="num">{r.head}</span>
									<span className="num">{r.inbox}</span>
									<span className="num dimv">
										{listsEnded ? endedAgo(r, now) : dueIn(r.due, now)}
									</span>
								</button>
							))}
							{next !== null && (
								<div className="note-line">
									more on the next page: ↓ past the last row
								</div>
							)}
						</div>
					)}
				</section>
				<section className="pane run-one" aria-label="the instance selected">
					{row === undefined ? (
						<div className="note-line">Nothing selected.</div>
					) : (
						<Selected
							row={row}
							ended={listsEnded}
							how={
								end === undefined
									? undefined
									: said(ending, {
											reading: () => undefined,
											failed: (line) => line,
											read: (read) => {
												const fact = read?.facts.find((f) => f.seq === end.seq);
												if (fact === undefined) return undefined;
												const { erased: _, ...left } = fact;
												return factSays(left);
											},
										})
							}
							erased={
								end === undefined ? undefined : readOf(ending)?.erased?.words
							}
							mapped={known.find((f) => f.name === row.flow)}
							now={now}
							acts={acts}
						/>
					)}
				</section>
			</div>
			<div className="run-side">
				<section
					className={
						holds === "coming" ? "pane run-coming focused" : "pane run-coming"
					}
					aria-label="coming up"
				>
					<div className="pane-head">
						<span className="title" data-key="c">
							Coming up
						</span>
						<span className="meta">
							<span>when the worker runs each ·</span>
							<span>ruler is log time</span>
						</span>
					</div>
					{said(coming, {
						reading: () => <div className="note-line">reading…</div>,
						failed: (line) => <div className="note-line">{line}</div>,
						read: (read) =>
							read.rows.length === 0 ? (
								<div className="note-line">Nothing is due.</div>
							) : (
								<DueRuler
									line={line}
									counts={dueCounts}
									selected={shown}
									current={holds === "coming" ? labelAt : undefined}
									open={open}
								/>
							),
					})}
				</section>
				{messages ? (
					<section className="pane run-latest" aria-label="a party's messages">
						<div className="pane-head">
							<span className="title" data-key="m">
								Latest · messages
							</span>
							<span className="meta">
								{party === undefined ? "every party · / one" : "newest first"} ·{" "}
								<kbd>m</kbd> facts
							</span>
						</div>
						{party === undefined ? (
							<div className="pane-body">
								{said(everyInbox, {
									reading: () => <div className="note-line">reading…</div>,
									failed: (line) => <div className="note-line">{line}</div>,
									read: (read) =>
										read.rows.length === 0 ? (
											<div className="note-line">No message is stored.</div>
										) : (
											<>
												{read.rows.map((m) => (
													<MessageLine
														key={`${m.entityId} ${m.seq}`}
														message={m}
														choose={toParty}
													/>
												))}
												{read.next !== null && (
													<div className="note-line">
														every party's newest {read.rows.length}
													</div>
												)}
											</>
										),
								})}
							</div>
						) : (
							<Inbox reading={inbox} choose={toParty} />
						)}
					</section>
				) : (
					<section className="pane run-latest" aria-label="the latest facts">
						<div className="pane-head">
							<span className="title" data-key="m">
								Latest facts
							</span>
							<span className="meta">
								newest first · <kbd>m</kbd> messages
							</span>
						</div>
						<Lines
							reading={latest}
							none="No fact is recorded."
							line={(f: LatestRead) => {
								const words = factWords(f, now);
								const step = factStep(f);
								return (
									<div className="ev" key={`${f.entityId} ${f.seq}`}>
										<span className="lowv">{clockOf(f.recordedAt)}</span>
										{f.state === null ? (
											<span className="mk lowv">·</span>
										) : (
											<Mark state={f.state} />
										)}
										<span className="evk">{kindWords(f)}</span>
										<span className="evid" title={f.entityId}>
											<IdCut id={f.entityId} />
											<span className="lowv"> #{f.seq}</span>
										</span>
										{(step ?? words) !== undefined && (
											<span className="evd">
												{step !== undefined && (
													<span className="evs">{step}</span>
												)}
												{step !== undefined && words !== undefined && " · "}
												{words}
											</span>
										)}
									</div>
								);
							}}
						/>
					</section>
				)}
			</div>
			{naming !== undefined && (
				<NameParty
					text={naming}
					setText={setNaming}
					done={(to) => {
						setNaming(undefined);
						if (to !== undefined) toParty(to === "" ? undefined : to);
					}}
				/>
			)}
			{toast}
			{asking.drawn}
		</main>
	);
}

export function awayLines(database: Reading<DatabaseRead>): ReactNode {
	const lines = (word: string, line: string) => (
		<>
			<div className="note-line">
				<span className="label">Database</span>{" "}
				<span className="v">{word}</span>
			</div>
			<div className="note-line">{line}</div>
		</>
	);
	return said(database, {
		reading: () => <div className="note-line">reading the database…</div>,
		failed: (line) => lines("not read", line),
		read: (read) =>
			read.database === "answering"
				? null
				: read.database === "no journal"
					? lines(
							"no journal",
							"The code states no journal: there is no running system to read.",
						)
					: read.database === "none found"
						? lines("none found", read.line)
						: lines(
								`${read.at === null ? "" : `${place(read.at)} · `}not answering`,
								read.line,
							),
	});
}

function NameParty({
	text,
	setText,
	done,
}: {
	text: string;
	setText: (text: string) => void;
	done: (party: string | undefined) => void;
}) {
	return (
		<div className="scrim" onPointerDown={() => done(undefined)}>
			<div
				className="canopy find"
				role="dialog"
				aria-label="name a party"
				onPointerDown={(e) => e.stopPropagation()}
			>
				<span className="prompt">/</span>
				<input
					value={text}
					placeholder="A party's id: its messages in Latest; empty, every party's"
					aria-label="a party's id"
					ref={(el) => el?.focus()}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Escape") done(undefined);
						else if (e.key === "Enter") done(text.trim());
						else return;
						e.preventDefault();
					}}
				/>
			</div>
		</div>
	);
}

const senderOf = (message: FactRead): string | undefined =>
	typeof message.payload.from === "string" ? message.payload.from : undefined;

export function PartyLink({
	party,
	choose,
	cut = false,
}: {
	party: string | undefined;
	choose: (party: string) => void;
	cut?: boolean;
}) {
	if (party === undefined) return <span className="lowv">(no party)</span>;
	return (
		<button
			type="button"
			className={cut ? "party cut" : "party"}
			title={cut ? party : undefined}
			onClick={() => choose(party)}
		>
			{cut ? <IdCut id={party} /> : party}
		</button>
	);
}

function IdCut({ id }: { id: string }) {
	const { head, tail } = idEnds(id);
	return (
		<>
			{head !== "" && <span className="id-head">{head}</span>}
			<span className="id-tail">
				<bdi>{tail}</bdi>
			</span>
		</>
	);
}

function MessageLine({
	message,
	choose,
	at,
}: {
	message: MessageRead;
	choose: (party: string) => void;
	at?: string | undefined;
}) {
	return (
		<div className={message.signal ? "run-line msg signal" : "run-line msg"}>
			<span className="lowv">{clockOf(message.recordedAt)}</span>{" "}
			<span className="msg-parties">
				<PartyLink party={senderOf(message)} choose={choose} cut />
				<span className="dimv"> → </span>
				{message.party === null ? (
					<span className="lowv">{message.entityId}</span>
				) : (
					<PartyLink party={message.party} choose={choose} cut />
				)}
			</span>
			<span className="msg-name">
				<span className="dimv"> · </span>
				{message.signal && <span className="label">signal </span>}
				{messageWords(message)}
				{message.erased !== undefined && (
					<span className="dimv"> · {message.erased.words}</span>
				)}
				{at !== undefined && <span className={stateClass(at)}> {at}</span>}
			</span>
		</div>
	);
}

export function Inbox({
	reading,
	choose,
}: {
	reading: Reading<InboxRead>;
	choose: (party: string) => void;
}) {
	return (
		<div className="pane-body">
			{said(reading, {
				reading: () => <div className="note-line">reading…</div>,
				failed: (line) => <div className="note-line">{line}</div>,
				read: (read) => (
					<>
						<div className="run-line inbox-of">
							<span className="v">{read.party}</span>
							<span className="dimv"> · its inbox to #{read.head}</span>
							{read.delivery !== null && (
								<span
									className={stateClass(read.delivery.next?.state ?? "none")}
								>
									{" "}
									· {deliveryWords(read.delivery)}
								</span>
							)}
						</div>
						{read.messages.length === 0 ? (
							<div className="note-line">No message reached it.</div>
						) : (
							read.messages.map((m) => (
								<MessageLine
									key={m.seq}
									message={m}
									choose={choose}
									at={
										read.delivery?.next?.seq === m.seq
											? read.delivery.next.state
											: undefined
									}
								/>
							))
						)}
						{read.next !== null && (
							<div className="note-line">
								the newest {read.messages.length} of {read.head}
							</div>
						)}
					</>
				),
			})}
		</div>
	);
}

function failedLine(counts: Reading<FlowCountsRead>): ReactNode {
	return said(counts, {
		reading: () => null,
		failed: (line) => <div className="note-line">{line}</div>,
		read: () => null,
	});
}

function Lines<R>({
	reading,
	none,
	line,
}: {
	reading: Reading<PageRead<R>>;
	none: string;
	line: (row: R) => ReactNode;
}) {
	return (
		<div className="pane-body">
			{said(reading, {
				reading: () => <div className="note-line">reading…</div>,
				failed: (line) => <div className="note-line">{line}</div>,
				read: (read) =>
					read.rows.length === 0 ? (
						<div className="note-line">{none}</div>
					) : (
						read.rows.map(line)
					),
			})}
		</div>
	);
}

export function Mark({ state }: { state: string }) {
	const mark = markOf(state);
	return mark === "" ? (
		<span className="mk" />
	) : (
		<span className={`mk ${stateClass(state)}`} role="img" aria-label={state}>
			{mark}
		</span>
	);
}

const atMark = (state: string): string =>
	state in STATE_MARKS && STATE_MARKS[state as keyof typeof STATE_MARKS].needs
		? "·"
		: markOf(state);

function RailRow({
	rail,
	row,
	flows,
	chosen,
	choose,
}: {
	rail: RailFlow;
	row: FlowsRead["flows"][number] | undefined;
	flows: CountedRead;
	chosen: boolean;
	choose: () => void;
}) {
	const { ended } = rail;
	return (
		<button
			type="button"
			className={chosen ? "lnk run-flow sel" : "lnk run-flow"}
			aria-current={chosen ? "true" : undefined}
			onClick={choose}
		>
			<span className="fname">
				<span className="v">{rail.flow ?? "every flow"}</span>
				{row?.version !== undefined && (
					<span className="lowv"> v{row.version}</span>
				)}
			</span>
			<span className="run-counts">
				{rail.marks.map((m) => (
					<span
						key={m.mark}
						className={
							m.needs ? (anyCounted(m.count) ? "st-held" : "lowv") : undefined
						}
					>
						<span className="mk">{m.mark}</span>
						{countWords(m.count)}
					</span>
				))}
				{ended !== undefined && (
					<span className="lowv">
						<Mark state="completed" />
						{countWords(ended)}
					</span>
				)}
			</span>
			<span className="fbar">
				{rail.marks.map((m) =>
					m.count.count === 0 ? null : (
						<i
							key={m.mark}
							className={
								m.needs
									? "b-needs"
									: m.mark === markOf("waiting")
										? "b-wait"
										: "b-run"
							}
							style={{ flexGrow: m.count.count }}
						/>
					),
				)}
			</span>
			{rail.flow === undefined ? (
				<span className="fsteps every lowv">
					{`${countWords(flows)} flow${flows.count === 1 && !flows.more ? "" : "s"} · ${
						ended === undefined
							? `${countWords(rail.open)} not over`
							: `${countWords(added([rail.open, ended]))} instances`
					}`}
				</span>
			) : (
				row !== undefined && (
					<span className="fsteps lowv">
						{[
							row.chain.map((c) => c.name).join(" › "),
							row.waits.some((w) => !w.timer)
								? `waits ${row.waits
										.filter((w) => !w.timer)
										.map((w) => w.name)
										.join(", ")}`
								: "",
						]
							.filter((p) => p !== "")
							.join(" · ")}
					</span>
				)
			)}
		</button>
	);
}

const TOP = 16;
const BOTTOM = 18;
const AXIS = 64;
const LABELS = 112;
const LINE = 19;
const LABEL_CHAR = 6.6;
const NOTE_CHAR = 6.05;
const NOTE_LINE = 13;
const SQUEEZE_LEAST = 0.7;
const BAR_MOST = 16;

const rulerId = (id: string): string => id.replace(/^[A-Za-z]+\./, "");

function DueRuler({
	line,
	counts,
	selected,
	current,
	open,
}: {
	line: DueLine;
	counts: Reading<DueCountsRead>;
	selected: string | undefined;
	current: number | undefined;
	open: (id: string) => void;
}) {
	const drawn = useRef<SVGSVGElement>(null);
	const [box, setBox] = useState({ width: 360, height: 380 });
	useEffect(() => {
		const svg = drawn.current;
		if (svg === null) return;
		const sized = new ResizeObserver(() =>
			setBox({ width: svg.clientWidth, height: svg.clientHeight }),
		);
		sized.observe(svg);
		return () => sized.disconnect();
	}, []);
	const parts = [
		LABELLED_WORDS,
		said(counts, {
			reading: () => "counting…",
			failed: (failure) => failure,
			read: () => dueCountWords(line),
		}),
	];
	const wide = box.width - 16;
	const notes =
		parts.join(" · ").length * NOTE_CHAR * SQUEEZE_LEAST <= wide
			? [parts.join(" · ")]
			: parts;
	const tall = Math.max(
		1,
		box.height - TOP - BOTTOM - (notes.length - 1) * NOTE_LINE,
	);
	const y = (at: number) => TOP + tall * at;
	let last = TOP + LINE / 2 - LINE;
	const room = Math.floor((box.width - LABELS - 8) / LABEL_CHAR);
	const fitted = (id: string, around: number) =>
		id.length + around <= room
			? id
			: `${id.slice(0, Math.max(1, room - around - 1))}…`;
	const labelled = line.marks.map((m) => {
		const at = y(m.at);
		last = Math.max(at, last + LINE);
		return { m, at, label: last };
	});
	const most = Math.max(1, ...line.bars.map((b) => b.count));
	return (
		<svg
			ref={drawn}
			className="due-ruler"
			role="img"
			aria-label="when each instance is due, on a ruler of log time"
		>
			{RULER_TICKS.map(([ms, word]) => (
				<g key={word}>
					<line
						className="due-tick"
						x1={AXIS - 6}
						x2={AXIS}
						y1={y(rulerAt(ms))}
						y2={y(rulerAt(ms))}
					/>
					<text
						className="due-tickw"
						x={AXIS - 10}
						y={y(rulerAt(ms)) + 3.5}
						textAnchor="end"
					>
						{word}
					</text>
				</g>
			))}
			{line.bars.map((bar) => {
				const width = 2 + (bar.count / most) * BAR_MOST;
				const top = y(bar.from);
				const height = Math.max(1, y(bar.to) - top - 1);
				return (
					<g key={bar.from} className="due-bar">
						<title>{`${countWords(bar)} due`}</title>
						<rect
							className="due-bin"
							x={AXIS + 3}
							y={top}
							width={width}
							height={height}
						/>
						{bar.more && (
							<text
								className="due-full"
								x={AXIS + 5 + width}
								y={top + height / 2 + 3.5}
							>
								+
							</text>
						)}
					</g>
				);
			})}
			<line
				className="due-axis"
				x1={AXIS}
				x2={AXIS}
				y1={TOP - 4}
				y2={TOP + tall + 4}
			/>
			<line
				className="due-now"
				x1={AXIS - 10}
				x2={box.width - 8}
				y1={y(0)}
				y2={y(0)}
			/>
			{line.due !== undefined && anyCounted(line.due) && (
				<g className="due-at-now">
					<title>{`${countWords(line.due)} due now`}</title>
					<rect
						className="due-mark now"
						x={AXIS - 3.5}
						y={y(0) - 3.5}
						width={7}
						height={7}
						transform={`rotate(45 ${AXIS} ${y(0)})`}
					/>
				</g>
			)}
			{labelled.map(({ m, at, label }, i) => {
				const word = dueWord(m.row);
				const left = span(m.left);
				const lead = (to: number) =>
					`M${AXIS} ${at} L${LABELS - 18} ${at} L${LABELS - 6} ${to} L${LABELS - 2} ${to}`;
				const marked = `translateY(${at}px)`;
				const traced = `path("${lead(label)}")`;
				const placed = `translateY(${label}px)`;
				const needs =
					STATE_MARKS[m.row.state as keyof typeof STATE_MARKS]?.needs;
				return (
					// biome-ignore lint/a11y/noStaticElementInteractions: the row opens from the table too, by enter
					<g
						key={m.row.id}
						className={[
							"due-item",
							...(m.row.id === selected ? ["sel"] : []),
							...(i === current ? ["cur"] : []),
						].join(" ")}
						onClick={() => open(m.row.id)}
					>
						<title>{m.row.id}</title>
						<path
							className="due-lead due-glide"
							d={lead(label)}
							style={{
								d: traced,
								transitionDuration: GLIDES,
								transitionDelay: SHOWN_AFTER,
							}}
						/>
						<g
							className="due-glide"
							style={{
								transform: marked,
								transitionDuration: GLIDES,
								transitionDelay: SHOWN_AFTER,
							}}
						>
							<rect
								className={needs ? "due-mark needs" : "due-mark"}
								x={AXIS - 3.5}
								y={-3.5}
								width={7}
								height={7}
								transform={`rotate(45 ${AXIS} 0)`}
							/>
						</g>
						<g
							className="due-glide due-placed"
							style={{
								transform: placed,
								transitionDuration: GLIDES,
								transitionDelay: SHOWN_AFTER,
							}}
						>
							<text className="due-label" x={LABELS} y={4}>
								<tspan
									className={`due-word${word === "retry" ? " retry" : ""}`}
								>
									{word}
								</tspan>{" "}
								<tspan>
									{fitted(rulerId(m.row.id), word.length + left.length + 2)}
								</tspan>{" "}
								<tspan className="due-left">{left}</tspan>
							</text>
						</g>
					</g>
				);
			})}
			{notes.map((note, i) => (
				<text
					key={note}
					className="due-note"
					x={box.width - 8}
					y={box.height - 4 - (notes.length - 1 - i) * NOTE_LINE}
					textAnchor="end"
					{...(note.length * NOTE_CHAR > wide
						? { textLength: wide, lengthAdjust: "spacingAndGlyphs" }
						: {})}
				>
					{note}
				</text>
			))}
		</svg>
	);
}

const endedAgo = (row: InstanceRow, now: number): string =>
	row.life.end === undefined
		? "–"
		: span(now - Date.parse(row.life.end.recordedAt));

function Selected({
	row,
	ended,
	how,
	erased,
	mapped,
	now,
	acts,
}: {
	row: InstanceRow;
	ended: boolean;
	how: string | undefined;
	erased: string | undefined;
	mapped: FlowsRead["flows"][number] | undefined;
	now: number;
	acts: Readonly<Record<string, (press: string) => void>>;
}) {
	const track = ended ? [] : trackOf(mapped?.chain ?? [], row);
	const due = dueIn(row.due, now);
	const taken = Object.entries(row.bounds);
	const offered = (act: string) => row.acts.includes(act);
	return (
		<div className="card">
			<div className="card-main">
				<div className="card-id">
					<Mark state={row.state} /> {row.id}
				</div>
				<div className="card-sub">
					<span className={stateClass(row.state)}>{row.state}</span>
					{[
						`${row.flow} v${row.version}`,
						row.segment > 1 ? `segment ${row.segment} of ${row.thread}` : "",
						atOf(row),
					]
						.filter((p) => p !== "")
						.map((p) => ` · ${p}`)
						.join("")}
					{how !== undefined && (
						<>
							{" · "}
							<span className="dimv" title={how}>
								{how}
							</span>
						</>
					)}
				</div>
				{erased !== undefined && <div className="card-erased">{erased}</div>}
				{track.length > 0 && (
					<div className="card-track">
						{track.map((t, i) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a step's place in its flow's chain
							<Fragment key={i}>
								{i > 0 && <span className="trk-sep">›</span>}
								<span
									className={t.at ? `trk cur ${stateClass(row.state)}` : "trk"}
								>
									{t.at && <Mark state={row.state} />} {t.name}
								</span>
							</Fragment>
						))}
					</div>
				)}
			</div>
			<Pairs
				cut
				pairs={[
					["by", row.by ?? "–"],
					["parent", row.parent ?? "–"],
					[
						"started",
						`${clockOf(row.startedAt)} · ${span(now - Date.parse(row.startedAt))} ago`,
					],
					["head · inbox", `${row.head} · ${row.inbox}`],
					ended
						? [
								"over",
								row.life.end === undefined
									? "–"
									: `${clockOf(row.life.end.recordedAt)} · ${endedAgo(row, now)} ago`,
							]
						: [
								"due",
								row.due === undefined
									? "none: only a fact landing changes it"
									: due === "now"
										? "now"
										: `${clockOf(row.due)} · in ${due}`,
							],
					...(taken.length === 0
						? []
						: [
								[
									"inbox taken",
									taken.map(([name, seq]) => `${name} to ${seq}`).join(", "),
								] as [string, ReactNode],
							]),
				]}
			/>
			<div className="card-acts">
				<button
					type="button"
					className="press primary"
					onClick={() => acts["open-instance"]?.("enter")}
				>
					<kbd>⏎</kbd> open
				</button>
				<button
					type="button"
					className="press"
					onClick={() => acts["copy-id"]?.("y")}
				>
					<kbd>y</kbd> copy id
				</button>
				{offered("resume") && (
					<button
						type="button"
						className="press"
						onClick={() => acts["resume-instance"]?.("R")}
					>
						<kbd>R</kbd> resume…
					</button>
				)}
				{offered("end") && (
					<button
						type="button"
						className="press danger"
						onClick={() => acts["end-instance"]?.("E")}
					>
						<kbd>E</kbd> end…
					</button>
				)}
			</div>
		</div>
	);
}

const ACTS = [
	["resume", "resume-instance"],
	["end", "end-instance"],
] as const;

export function ActsLine({ row }: { row: InstanceRow }) {
	const offered = ACTS.filter(([act]) => row.acts.includes(act));
	if (offered.length === 0) return null;
	return (
		<span className="acts-line">
			{offered.map(([act, key]) => (
				<span key={act}>
					<kbd>{KEYS.find((k) => k.act === key)?.press[0]}</kbd> {act}
				</span>
			))}
			<span className="lowv">each asks first</span>
		</span>
	);
}

export function Pairs({
	pairs,
	cut = false,
}: {
	pairs: readonly [string, ReactNode][];
	cut?: boolean;
}) {
	return (
		<div className="kv-grid">
			{pairs.map(([label, value]) => (
				<Fragment key={label}>
					<span className="label">{label}</span>
					<span title={cut && typeof value === "string" ? value : undefined}>
						{value}
					</span>
				</Fragment>
			))}
		</div>
	);
}
