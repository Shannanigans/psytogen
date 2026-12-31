import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import type { FlowDiagram } from "../diagram.js";
import type { ActOn } from "../frame.js";
import { type Answered, inner, readOf, said } from "../reading.js";
import type {
	ChildrenRead,
	CostRead,
	DatabaseRead,
	FactRead,
	FamilyFactsRead,
	FlowRead,
	FlowsRead,
	InstancePageRead,
	PageRead,
	SpanRead,
} from "../reads.js";
import { useAsking } from "./act-dialog.js";
import {
	flowAddress,
	instanceAddress,
	queryOf,
	screenAddress,
	whereOf,
} from "./addresses.js";
import { useCaseAsking } from "./case-act.js";
import { FlowDrawing, Legend } from "./flows-screen.js";
import { useActs } from "./frame.js";
import {
	actWords,
	arrivalsOf,
	type Bar,
	barOf,
	barsOf,
	factKey,
	failuresIn,
	listedOf,
	SCALE_NOTE,
	stepFrom,
	type Timeline,
	timelineOf,
	wiresOf,
} from "./instance.js";
import {
	clockOf,
	costLines,
	countWords,
	creditsWords,
	deliveryWords,
	factPlace,
	factSays,
	factStep,
	factWords,
	isMessage,
	kindWords,
	nodesAt,
	type Place,
	type PlaceOn,
	placeOn,
	type Reached,
	reachedIn,
	span,
	spendWords,
	stateWords,
} from "./instances.js";
import {
	ActsLine,
	awayLines,
	Mark,
	Pairs,
	PartyLink,
	stateClass,
	useNow,
} from "./instances-screen.js";
import { TRACES, type Trace, useInstancesView } from "./instances-view.js";
import { faces, keyOf } from "./keys.js";
import { useEvents, useJournal, useRead, useWhere } from "./served.js";
import { useToast } from "./toast.js";

type Pick = { readonly key: string | undefined; readonly at: number };

type Side = "journal" | "inbox" | "related" | "acts";

const HEAD: Pick = { key: undefined, at: Number.MAX_SAFE_INTEGER };

const ZOOM_MOST = 8;

export const CHILD_LANES = 3;

type Child = ChildrenRead["rows"][number];

type Related =
	| { readonly kind: "party"; readonly party: string }
	| { readonly kind: "child"; readonly child: Child };

function useLane(
	where: ReturnType<typeof whereOf>,
	tick: number,
	id: string | undefined,
): InstancePageRead | undefined {
	const lane = readOf(
		inner(
			useRead<Answered<InstancePageRead | null>>(
				where,
				id === undefined ? -1 : tick,
				id === undefined ? undefined : ["instance"],
				queryOf({ id }),
			),
		),
	);
	return lane === null || lane?.row.id !== id ? undefined : lane;
}

export function InstanceScreen() {
	const { project = "", id = "" } = useParams();
	const where = useMemo(() => whereOf(project), [project]);
	const watched = useWhere();
	const navigate = useNavigate();
	const { changes } = useEvents();
	const journal = useJournal();
	const [paused, setPaused] = useState<number | undefined>(undefined);
	const [resumed, setResumed] = useState(0);
	const tick = paused ?? changes + journal + resumed;
	const now = useNow(paused !== undefined);
	const database = useRead<DatabaseRead>(where, tick, ["database"]);
	const answering = readOf(database)?.database === "answering";
	const [befores, setBefores] = useState<readonly number[]>([]);
	const [pick, setPick] = useState<Pick>(HEAD);
	const [message, setMessage] = useState<number | undefined>(undefined);
	const [side, setSide] = useState<Side>("journal");
	const [partyAt, setPartyAt] = useState(0);
	const [zoom, setZoom] = useState(1);
	const [childBefores, setChildBefores] = useState<readonly string[]>([]);
	const [familyBefores, setFamilyBefores] = useState<readonly string[]>([]);
	const [actBefores, setActBefores] = useState<readonly string[]>([]);
	const [actAt, setActAt] = useState<number | undefined>(undefined);
	const [kinShown, setKinShown] = useState(true);
	const { toast, say } = useToast();
	const {
		view: { trace },
		setParty,
		setLatest,
		setShown,
		setTrace,
	} = useInstancesView();
	const asking = useAsking({
		where,
		database: readOf(database),
		say,
		again: () => setResumed((n) => n + 1),
	});
	const casing = useCaseAsking({
		where,
		tick: changes,
		say,
		again: () => setResumed((n) => n + 1),
	});
	const [shownId, setShownId] = useState(id);
	if (shownId !== id) {
		setShownId(id);
		setBefores([]);
		setPick(HEAD);
		setMessage(undefined);
		setSide("journal");
		setPartyAt(0);
		setZoom(1);
		setChildBefores([]);
		setFamilyBefores([]);
		setActBefores([]);
		setActAt(undefined);
	}
	const page = inner(
		useRead<Answered<InstancePageRead | null>>(
			where,
			answering && id !== "" ? tick : -1,
			["instance"],
			queryOf({ id, before: befores.at(-1)?.toString() }),
		),
	);
	const read = readOf(page) ?? undefined;
	const kin = inner(
		useRead<Answered<ChildrenRead | null>>(
			where,
			answering && id !== "" ? tick : -1,
			["children"],
			queryOf({ id }),
		),
	);
	const paging = childBefores.at(-1);
	const kinPaged = inner(
		useRead<Answered<ChildrenRead | null>>(
			where,
			answering && paging !== undefined ? tick : -1,
			paging === undefined ? undefined : ["children"],
			queryOf({ id, before: paging }),
		),
	);
	const family = readOf(kin) ?? undefined;
	const listed =
		paging === undefined ? family : (readOf(kinPaged) ?? undefined);
	const children = listed?.rows ?? [];
	const laneIds = kinShown
		? (family?.rows ?? []).slice(0, CHILD_LANES).map((c) => c.id)
		: [];
	const lanes = [
		useLane(where, tick, laneIds[0]),
		useLane(where, tick, laneIds[1]),
		useLane(where, tick, laneIds[2]),
	].flatMap((lane) => (lane === undefined ? [] : [lane]));
	const kinFacts = kinShown && (family?.count.count ?? 0) > 0;
	const familyRead = readOf(
		inner(
			useRead<Answered<FamilyFactsRead>>(
				where,
				answering && kinFacts ? tick : -1,
				kinFacts ? ["familyFacts"] : undefined,
				queryOf({ id, before: familyBefores.at(-1) }),
			),
		),
	);
	const tooLarge =
		familyRead !== undefined && "tooLarge" in familyRead
			? familyRead.tooLarge
			: undefined;
	const familyPage =
		kinFacts && familyRead !== undefined && "rows" in familyRead
			? familyRead
			: undefined;
	const withKin = kinFacts && tooLarge === undefined;
	const facts = read?.facts ?? [];
	const listing = listedOf(
		withKin ? [...(familyPage?.rows ?? [])].reverse() : facts,
		id,
	);
	const older = withKin ? familyPage?.next : read?.next;
	const paged = withKin ? familyBefores.length > 0 : befores.length > 0;
	const found = listing.findIndex((l) => l.key === pick.key);
	const at =
		found >= 0 ? found : Math.max(0, Math.min(pick.at, listing.length - 1));
	const actsRead = readOf(
		inner(
			useRead<Answered<PageRead<FactRead>>>(
				where,
				answering && id !== "" ? tick : -1,
				["actsOn"],
				queryOf({ id, before: actBefores.at(-1) }),
			),
		),
	);
	const actRows = actsRead?.rows ?? [];
	const actChosen =
		side === "acts" ? actRows.find((a) => a.seq === actAt) : undefined;
	const inbox = read?.inbox ?? [];
	const arrived = inbox.find((m) => m.seq === message);
	const wrote = read?.wrote ?? [];
	const related: readonly Related[] = [
		...wrote.map((w): Related => ({ kind: "party", party: w.party })),
		...children.map((child): Related => ({ kind: "child", child })),
	];
	const party = Math.min(partyAt, related.length - 1);
	const item = listing[at];
	const fact = item?.fact;
	const chosen = item?.own === true ? item.fact.seq : undefined;
	const stoodOn = [read?.row.life.hold?.seq, read?.row.life.end?.seq];
	const failures = useMemo(() => failuresIn(read?.spans ?? []), [read?.spans]);
	const head = read?.row.head;
	const flowOf = useFlowOf(where, read?.row.flow);
	const place =
		read === undefined ? undefined : placeOn(flowOf.diagram, read.row);
	const factNodes =
		flowOf.diagram === undefined || fact === undefined || chosen === undefined
			? undefined
			: nodesAt(flowOf.diagram, factPlace(fact));
	const reached =
		family === undefined || flowOf.diagram === undefined
			? undefined
			: reachedIn(
					flowOf.diagram,
					family.done,
					place?.drawn === "here" ? place.nodes : new Set(),
				);

	const cases = read?.row.acts.includes("case") === true;
	useEffect(() => {
		setShown({ id, head, cases });
	}, [id, head, cases, setShown]);
	useEffect(() => () => setShown(undefined), [setShown]);

	const chosenKey = item?.key;
	useEffect(() => {
		if (chosenKey === undefined) return;
		if (pick.key !== chosenKey) setPick({ key: chosenKey, at });
		document
			.querySelector(".inst-facts .row.sel")
			?.scrollIntoView({ block: "nearest" });
	}, [chosenKey, at, pick.key]);
	useEffect(() => {
		if (actAt === undefined) return;
		document
			.querySelector(".inst-acts .row.sel")
			?.scrollIntoView({ block: "nearest" });
	}, [actAt]);
	useEffect(() => {
		if (message === undefined) return;
		document
			.querySelector(".inst-inbox .row.sel")
			?.scrollIntoView({ block: "nearest" });
	}, [message]);
	const chosenRelated = side === "related" ? related[party] : undefined;
	const relatedId =
		chosenRelated?.kind === "child"
			? chosenRelated.child.id
			: chosenRelated?.party;
	useEffect(() => {
		if (relatedId === undefined) return;
		document
			.querySelector(".inst-related .run-line.sel")
			?.scrollIntoView({ block: "nearest" });
	}, [relatedId]);

	const toJournal = () => {
		setSide("journal");
		setMessage(undefined);
	};
	const move = (by: 1 | -1) => {
		if (side === "inbox") {
			const to = inbox[inbox.findIndex((m) => m.seq === message) + by];
			if (to !== undefined) setMessage(to.seq);
			return;
		}
		if (side === "acts") {
			const from = actRows.findIndex((a) => a.seq === actAt);
			const to = from + by;
			const next = actsRead?.next;
			if (to >= actRows.length && next != null) {
				setActBefores((b) => [...b, next]);
				setActAt(undefined);
			} else if (to < 0 && actBefores.length > 0) {
				setActBefores((b) => b.slice(0, -1));
				setActAt(undefined);
			} else {
				const act = actRows[Math.max(0, Math.min(to, actRows.length - 1))];
				if (act !== undefined) setActAt(act.seq);
			}
			return;
		}
		if (side === "related") {
			const next = listed?.next;
			if (by === 1 && party === related.length - 1 && next != null) {
				setChildBefores((b) => [...b, next]);
				setPartyAt(wrote.length);
			} else if (
				by === -1 &&
				party === wrote.length &&
				childBefores.length > 0
			) {
				setChildBefores((b) => b.slice(0, -1));
				setPartyAt(Number.MAX_SAFE_INTEGER);
			} else {
				setPartyAt(Math.max(0, Math.min(party + by, related.length - 1)));
			}
			return;
		}
		setMessage(undefined);
		const to = at + by;
		if (to < 0 && older != null) {
			if (typeof older === "string") setFamilyBefores((b) => [...b, older]);
			else setBefores((b) => [...b, older]);
			setPick(HEAD);
		} else if (to >= listing.length && paged) {
			if (withKin) setFamilyBefores((b) => b.slice(0, -1));
			else setBefores((b) => b.slice(0, -1));
			setPick({ key: undefined, at: 0 });
		} else if (listing[to] !== undefined) {
			setPick({ key: listing[to]?.key, at: to });
		}
	};
	const ownAbove = (): number =>
		listing.slice(0, at + 1).findLast((l) => l.own)?.fact.seq ?? 0;
	const go = (to: string | undefined) => {
		if (to !== undefined && to !== id) navigate(instanceAddress(watched, to));
	};
	const toParty = (party: string) => {
		setParty(party);
		setLatest("messages");
		navigate(screenAddress(watched, "instances"));
	};
	const acts: Record<ActOn<"instance">, (press: string) => void> = {
		"add-case": () => casing.ask(read?.row),
		"end-instance": () => asking.ask("end", read?.row),
		"resume-instance": () => asking.ask("resume", read?.row),
		"fact-up": () => move(-1),
		"fact-down": () => move(1),
		step: (press) => {
			if (read === undefined || item === undefined) return;
			const to = stepFrom(read.spans, ownAbove(), press === "]" ? 1 : -1);
			if (to === undefined) return;
			const key = factKey({ entityId: id, seq: to });
			const index = listing.findIndex((l) => l.key === key);
			if (index < 0) return;
			toJournal();
			setPick({ key, at: index });
		},
		head: () => {
			toJournal();
			setBefores([]);
			setFamilyBefores([]);
			setPick(HEAD);
		},
		inbox: () => {
			if (side === "inbox") return toJournal();
			setSide("inbox");
			if (arrived === undefined) setMessage(inbox[0]?.seq);
		},
		related: () => setSide(side === "related" ? "journal" : "related"),
		acts: () => {
			if (side === "acts") return toJournal();
			setSide("acts");
			setMessage(undefined);
			if (actChosen === undefined) setActAt(actRows[0]?.seq);
		},
		"open-party": () => {
			if (side === "journal" && item !== undefined && !item.own) {
				go(item.fact.entityId);
				return;
			}
			const to = related[party];
			if (side !== "related" || to === undefined) return;
			if (to.kind === "party") toParty(to.party);
			else go(to.child.id);
		},
		children: () => {
			setKinShown((shown) => !shown);
			setBefores([]);
			setFamilyBefores([]);
		},
		parent: () =>
			read?.row.parent === undefined
				? say("no flow started this one: it has no parent")
				: go(read.row.parent),
		"time-in": () => setZoom((z) => Math.min(ZOOM_MOST, z * 1.5)),
		"time-out": () => setZoom((z) => Math.max(1, z / 1.5)),
		"time-whole": () => setZoom(1),
		"timeline-or-diagram": () =>
			setTrace((t) => (t === "timeline" ? "diagram" : "timeline")),
		segment: (press) => go(read?.segments[Number(press) - 1]?.id),
		"instance-flow": () => {
			if (read !== undefined) navigate(flowAddress(watched, read.row.flow));
		},
		"copy-instance": () => {
			if (id === "") return;
			navigator.clipboard?.writeText(id).then(
				() => say(`copied ${id}`),
				() => say("the id could not be copied"),
			);
		},
		"hold-still": () => {
			if (paused === undefined) return setPaused(tick);
			setPaused(undefined);
			setResumed((n) => n + 1);
		},
		"to-instances": () => navigate(screenAddress(watched, "instances")),
	};
	useActs({ ...acts, ...(casing.open ? casing.keys : asking.keys) }, [
		...(read?.row.acts.includes("resume") === true
			? []
			: ["resume-instance" as const]),
		...(read?.row.acts.includes("end") === true
			? []
			: ["end-instance" as const]),
	]);

	if (!answering || id === "") {
		return (
			<main
				className="screen instance-screen run-away"
				aria-label="one instance"
			>
				<section className="pane">
					<div className="pane-head">
						<span className="title">{id === "" ? "Instance" : id}</span>
						<span className="meta">read from the project's database</span>
					</div>
					{id === "" ? (
						<div className="note-line">
							No instance named: enter on a row of Instances opens one.
						</div>
					) : (
						awayLines(database)
					)}
				</section>
			</main>
		);
	}

	return (
		<main className="screen instance-screen" aria-label="one instance">
			<div className="inst-main" data-trace={trace}>
				{said(page, {
					reading: () => (
						<section className="pane inst-head">
							<div className="note-line">reading {id}…</div>
						</section>
					),
					failed: (line) => (
						<section className="pane inst-head">
							<div className="note-line">{line}</div>
						</section>
					),
					read: (answer) =>
						answer === null ? (
							<section className="pane inst-head">
								<div className="note-line">
									No instance {id}: the database holds no row of that id.
								</div>
							</section>
						) : (
							<Head
								answer={answer}
								family={family}
								now={now}
								paused={paused !== undefined}
							/>
						),
				})}
				{read !== undefined && (
					<>
						<section className="pane inst-trace" aria-label="its trace">
							<div className="pane-head">
								<Tabs trace={trace} choose={setTrace} />
								<span className="meta">
									{trace === "timeline" ? (
										<>
											<span className="inst-as-read">
												this instance · its inbox · its children
												{lanesWords(kinShown, family?.count, laneIds.length)} ·{" "}
												{SCALE_NOTE} ·
											</span>
											<kbd>+</kbd> <kbd>−</kbd> zoom
											{zoom > 1 && ` ×${zoom.toFixed(1)}`}
										</>
									) : (
										<>
											<span className="v">
												{read.row.flow}
												{flowOf.mapped?.version === undefined
													? ""
													: ` v${flowOf.mapped.version}`}
											</span>
											<span className="inst-as-read">
												· its steps and waits, as the map reads them
											</span>
											· {placeWords(place)} · <kbd>f</kbd> on the Flows screen
										</>
									)}
								</span>
							</div>
							<div
								className="inst-panel"
								role="tabpanel"
								id={PANEL}
								aria-labelledby={tabOf(trace)}
							>
								{trace === "timeline" ? (
									<Lane
										line={timelineOf(
											read.spans,
											facts,
											befores.length > 0
												? undefined
												: read.row.life.end === undefined
													? new Date(now).toISOString()
													: inbox[0]?.recordedAt,
											[...inbox, ...lanes.flatMap((lane) => lane.facts)],
										)}
										read={read}
										lanes={lanes}
										chosen={chosen}
										inbox={inbox}
										facts={facts}
										message={arrived?.seq}
										zoom={zoom}
										now={
											befores.length === 0 && read.row.life.end === undefined
										}
										failures={failures}
									/>
								) : (
									<FlowBody
										row={read.row}
										listed={flowOf.listed !== undefined}
										mapped={flowOf.mapped !== undefined}
										diagram={flowOf.diagram}
										place={place}
										reached={reached}
										fact={factNodes}
									/>
								)}
							</div>
						</section>
						<section
							className={`pane inst-facts${side === "journal" ? " focused" : ""}`}
							aria-label="its facts"
						>
							<div className="pane-head">
								<span className="title">Facts</span>
								<span className="meta">
									{withKin
										? familyPage === undefined
											? "reading its children's facts…"
											: `${listing.length} facts · with children`
										: facts.length === 0
											? "no fact"
											: `${facts.length} facts · seq ${facts[0]?.seq}–${facts.at(-1)?.seq} of ${read.row.head} · this instance`}
									{tooLarge !== undefined && kinFacts && " alone"}
									{older != null && " · ↑ above the first, the page before"}
									{paged && " · . the head"}
									{(family?.count.count ?? 0) > 0 && (
										<>
											{" "}
											· <kbd>c</kbd> children
										</>
									)}
								</span>
							</div>
							<div className="pane-body">
								{tooLarge !== undefined && kinFacts && (
									<div className="note-line inst-too-large">
										With its children's segments it is more than{" "}
										{tooLarge.toLocaleString("en")} journals: each child's facts
										are on its own screen, <kbd>r</kbd> Related.
									</div>
								)}
								<div className="row head fact-cols">
									<span className="num">seq</span>
									<span>where</span>
									<span className="num">since start</span>
									<span>at</span>
									<span>kind</span>
									<span>step</span>
									<span>what it says</span>
								</div>
								{listing.map(({ fact: f, key, own, where: place }, i) => (
									<button
										type="button"
										key={key}
										className={`row fact-cols${!own ? " kin" : stoodOn.includes(f.seq) ? ` k-${read.row.state}` : failures.has(f.seq) ? " failed" : ""}${i === at ? " sel" : ""}`}
										aria-current={i === at ? "true" : undefined}
										title={own ? undefined : `${f.entityId} · ⏎ opens it`}
										onClick={() => {
											toJournal();
											setPick({ key, at: i });
										}}
										onDoubleClick={own ? undefined : () => go(f.entityId)}
									>
										<span className="num">{f.seq}</span>
										<span className={own ? "dimv" : "lowv"}>{place}</span>
										<span className="num dimv">
											{sinceStart(f.recordedAt, read.row.startedAt)}
										</span>
										<span className="dimv">{clockOf(f.recordedAt)}</span>
										<span>{kindWords(f)}</span>
										<span className="v">{factStep(f) ?? ""}</span>
										<span className="dimv">{factWords(f, now) ?? ""}</span>
									</button>
								))}
							</div>
						</section>
					</>
				)}
			</div>
			<div className="inst-side">
				{read !== undefined && read.segments.length > 1 && (
					<section className="pane inst-segments" aria-label="its segments">
						<div className="pane-head">
							<span className="title">Segments</span>
							<span className="meta">newest ten · 1–9 opens one</span>
						</div>
						<div className="pane-body seg-chips">
							{read.segments.map((s, i) => (
								<button
									type="button"
									key={s.id}
									className={s.id === id ? "seg sel" : "seg"}
									aria-current={s.id === id ? "true" : undefined}
									onClick={() => go(s.id)}
								>
									{i < 9 && <kbd>{i + 1}</kbd>}
									<span className="v">#{s.segment}</span>{" "}
									<span className={stateClass(s.state)}>
										{[s.state, s.holdReason]
											.filter((p) => p !== undefined)
											.join(" · ")}
									</span>
								</button>
							))}
						</div>
					</section>
				)}
				<section className="pane inst-fact" aria-label="the fact chosen">
					<div className="pane-head">
						<span className="title">Fact</span>
						{(arrived ?? actChosen ?? fact) !== undefined && (
							<span className="meta">
								{arrived !== undefined
									? "inbox"
									: actChosen !== undefined
										? "act"
										: item?.where}{" "}
								· seq {(arrived ?? actChosen ?? fact)?.seq}
							</span>
						)}
					</div>
					{arrived !== undefined ? (
						<Chosen fact={arrived} now={now} />
					) : actChosen !== undefined ? (
						<Chosen fact={actChosen} now={now} />
					) : fact === undefined ? (
						<div className="note-line">No fact chosen.</div>
					) : (
						<Chosen
							fact={fact}
							now={now}
							wait={
								chosen === undefined
									? undefined
									: read?.spans.find(
											(s) => s.kind === "wait" && s.seq === chosen,
										)
							}
						/>
					)}
				</section>
				{family !== undefined && (
					<CostPane alone={family.alone} withChildren={family.withChildren} />
				)}
				{read !== undefined && (
					<section
						className={`pane inst-related${side === "related" ? " focused" : ""}`}
						aria-label="its parties"
					>
						<div className="pane-head">
							<span className="title" data-key="r">
								Related
							</span>
							<span className="meta">⏎ opens · u the parent</span>
						</div>
						<div className="pane-body">
							{read.row.parent === undefined ? (
								<div className="run-line lowv">no parent</div>
							) : (
								<div className="run-line">
									<span className="dimv">parent </span>
									<button
										type="button"
										className="party"
										onClick={() => go(read.row.parent)}
									>
										{read.row.parent}
									</button>
								</div>
							)}
							{wrote.length === 0 ? (
								<div className="note-line">
									No step on this page wrote to a party.
								</div>
							) : (
								wrote.map((w, i) => (
									<div
										className={
											side === "related" && i === party
												? "run-line sel"
												: "run-line"
										}
										key={w.party}
									>
										<span className="dimv">wrote to </span>
										<PartyLink party={w.party} choose={toParty} />
										{w.delivery !== null && (
											<span
												className={stateClass(w.delivery.next?.state ?? "none")}
											>
												{" "}
												· {deliveryWords(w.delivery)}
											</span>
										)}
									</div>
								))
							)}
							{childBefores.length > 0 && (
								<div className="run-line lowv">
									↑ above the first child, the page before
								</div>
							)}
							{children.length === 0 && childBefores.length === 0
								? listed !== undefined && (
										<div className="run-line lowv">no child</div>
									)
								: children.map((c, i) => (
										<div
											className={
												side === "related" && wrote.length + i === party
													? "run-line kid sel"
													: "run-line kid"
											}
											key={c.id}
										>
											<Mark state={c.state} />
											<PartyLink party={c.id} choose={go} cut />
											<span className={stateClass(c.state)}>
												{stateWords(c)}
											</span>
											{c.cost.calls > 0 && (
												<span className="dimv">
													·{" "}
													{c.cost.credits > 0
														? `${creditsWords(c.cost.credits, c.cost.more)} cr`
														: "unpriced"}
												</span>
											)}
										</div>
									))}
							{listed?.next != null && (
								<div className="run-line lowv">
									↓ past the last child, the page after
								</div>
							)}
						</div>
					</section>
				)}
				{read !== undefined &&
					(actRows.length > 0 || actBefores.length > 0 || side === "acts") && (
						<section
							className={`pane inst-acts${side === "acts" ? " focused" : ""}`}
							aria-label="the acts on it"
						>
							<div className="pane-head">
								<span className="title" data-key="a">
									Acts
								</span>
								<span className="meta">from outside, newest first</span>
							</div>
							<div className="pane-body">
								{actBefores.length > 0 && (
									<div className="run-line lowv">
										↑ above the first act, the page before
									</div>
								)}
								{actsRead !== undefined && actRows.length === 0 && (
									<div className="note-line">
										No act: nobody resumed or ended it from outside.
									</div>
								)}
								{actRows.map((a) => {
									const { did, by, why } = actWords(a, read.row.life.end?.seq);
									return (
										<button
											type="button"
											key={a.seq}
											className={
												a.seq === actChosen?.seq
													? "row act-cols sel"
													: "row act-cols"
											}
											aria-current={
												a.seq === actChosen?.seq ? "true" : undefined
											}
											onClick={() => {
												setSide("acts");
												setMessage(undefined);
												setActAt(a.seq);
											}}
										>
											<span className="num">{a.seq}</span>
											<span
												className={did === "ended" ? stateClass("ended") : ""}
											>
												{did}
											</span>
											<span className="dimv">{clockOf(a.recordedAt)}</span>
											<span className="act-by">
												<span className={by === undefined ? "lowv" : "v"}>
													{by === undefined ? "nobody recorded" : `by ${by}`}
												</span>
												{why !== undefined && (
													<span className="dimv"> · {why}</span>
												)}
											</span>
										</button>
									);
								})}
								{actsRead?.next != null && (
									<div className="run-line lowv">
										↓ past the last act, the page after
									</div>
								)}
							</div>
						</section>
					)}
				{read !== undefined && (
					<section
						className={`pane inst-inbox${side === "inbox" ? " focused" : ""}`}
						aria-label="its inbox"
					>
						<div className="pane-head">
							<span className="title" data-key="i">
								Inbox
							</span>
							<span className="meta">
								{inbox.length === 0
									? "no message"
									: `the newest ${inbox.length} of ${read.row.inbox}, newest first`}
							</span>
						</div>
						<div className="pane-body">
							{inbox.map((m) => (
								<button
									type="button"
									key={m.seq}
									className={
										m.seq === message ? "row msg-cols sel" : "row msg-cols"
									}
									aria-current={m.seq === message ? "true" : undefined}
									onClick={() => {
										setSide("inbox");
										setMessage(m.seq);
									}}
								>
									<span className="num">{m.seq}</span>
									<span className="dimv">{clockOf(m.recordedAt)}</span>
									<span>
										{typeof m.payload.from === "string"
											? m.payload.from
											: isMessage(m)
												? "(no party)"
												: kindWords(m)}
									</span>
									<span className="dimv">
										{typeof m.payload.name === "string" ? m.payload.name : ""}
									</span>
									{(m.erased !== undefined || !isMessage(m)) && (
										<span className="msg-erased">
											{m.erased?.words ?? factWords(m)}
										</span>
									)}
								</button>
							))}
						</div>
					</section>
				)}
			</div>
			{toast}
			{asking.drawn}
			{casing.drawn}
		</main>
	);
}

function Head({
	answer,
	family,
	now,
	paused,
}: {
	answer: InstancePageRead;
	family: ChildrenRead | undefined;
	now: number;
	paused: boolean;
}) {
	const { row, agent, delivery, facts, erased } = answer;
	const head = facts.at(-1);
	const held = facts.find((f) => f.seq === row.life.hold?.seq)?.payload.error;
	const due = row.due === undefined ? undefined : Date.parse(row.due) - now;
	const taken = Object.entries(row.bounds);
	const pairs: (readonly [string, ReactNode, (string | undefined)?])[] = [
		[
			"started",
			clockOf(row.startedAt),
			`${span(now - Date.parse(row.startedAt))} ago`,
		],
		[
			"head",
			String(row.head),
			head?.seq === row.head ? kindWords(head) : undefined,
		],
		["inbox", String(row.inbox)],
		...(family === undefined
			? []
			: ([
					[
						"children",
						countWords(family.count),
						family.count.count === 0
							? undefined
							: `${countWords({ count: family.count.completed, more: family.count.more })} completed`,
					],
					[
						"cost",
						<>
							{creditsWords(family.alone.credits, family.alone.more)}
							<span className="dimv"> cr · with children </span>
							{creditsWords(
								family.withChildren.credits,
								family.withChildren.more,
							)}
							<span className="dimv"> cr</span>
						</>,
					],
				] as const)),
		...(due === undefined
			? []
			: [["due", due <= 0 ? "now" : `in ${span(due)}`] as const]),
		...(taken.length === 0
			? []
			: [
					[
						"inbox taken",
						taken.map(([name, seq]) => `${name} to ${seq}`).join(", "),
					] as const,
				]),
	];
	return (
		<section className="pane inst-head" aria-label="the instance">
			<div className="inst-title">
				<Mark state={row.state} />
				<span className="inst-id">{row.id}</span>
				{agent !== null && <span className="dimv">always on · {agent}</span>}
				{paused && <span className="lowv">paused</span>}
			</div>
			<div className="inst-state">
				<span className={stateClass(row.state)}>{stateWords(row)}</span>
				{[
					`${row.flow} v${row.version}`,
					row.segment > 1
						? `segment ${row.segment} of ${row.thread}`
						: undefined,
					row.by === undefined ? undefined : `by ${row.by}`,
				]
					.filter((p) => p !== undefined)
					.map((p) => ` · ${p}`)
					.join("")}
				{typeof held === "string" && (
					<span className={stateClass(row.state)}> · {held}</span>
				)}
			</div>
			{erased !== null && <div className="inst-erased">{erased.words}</div>}
			{delivery !== null && (
				<div
					className={`inst-delivery ${stateClass(delivery.next?.state ?? "none")}`}
				>
					{deliveryWords(delivery)}
					{delivery.next?.message != null && (
						<span className="dimv">
							{" "}
							·{" "}
							{delivery.next.message.erased?.words ??
								JSON.stringify(delivery.next.message.payload.payload)}
						</span>
					)}
				</div>
			)}
			<div className="inst-facts-line">
				{pairs.map(([label, value, after]) => (
					<span key={label}>
						<span className="label">{label}</span>{" "}
						<span className="v">{value}</span>
						{after !== undefined && <span className="dimv"> · {after}</span>}
					</span>
				))}
				{row.acts.length > 0 && (
					<span className="inst-acts-line">
						<ActsLine row={row} />
					</span>
				)}
			</div>
		</section>
	);
}

const sinceStart = (at: string, started: string): string => {
	const ms = Date.parse(at) - Date.parse(started);
	return ms < 1000 ? `+${Math.max(0, ms)}ms` : `+${span(ms)}`;
};

const PANEL = "inst-trace-panel";

const tabOf = (trace: Trace): string => `inst-tab-${trace}`;

export function Tabs({
	trace,
	choose,
}: {
	trace: Trace;
	choose: (trace: Trace) => void;
}) {
	const key = faces(keyOf("timeline-or-diagram")).join(" ");
	return (
		<>
			<kbd>{key}</kbd>
			<span
				className="seg-btns"
				role="tablist"
				aria-label="its timeline or its flow's diagram"
				data-key={keyOf("timeline-or-diagram")}
			>
				{TRACES.map((t) => (
					<button
						type="button"
						role="tab"
						key={t}
						id={tabOf(t)}
						aria-selected={t === trace}
						aria-controls={PANEL}
						title={`the timeline or the diagram · ${key}`}
						onClick={() => choose(t)}
					>
						{t === "timeline" ? "Timeline" : "Diagram"}
					</button>
				))}
			</span>
		</>
	);
}

function useFlowOf(
	where: ReturnType<typeof whereOf>,
	flow: string | undefined,
) {
	const { changes } = useEvents();
	const listed = readOf(
		useRead<FlowsRead>(
			where,
			changes,
			flow === undefined ? undefined : ["flows"],
		),
	)?.flows;
	const mapped = listed?.find((f) => f.name === flow);
	const drawn = readOf(
		useRead<FlowRead>(
			where,
			changes,
			mapped === undefined ? undefined : ["flow", mapped.name],
		),
	);
	return {
		listed,
		mapped,
		diagram:
			drawn !== undefined && drawn.row.name === flow
				? drawn.diagram
				: undefined,
	};
}

export const placeWords = (place: PlaceOn | undefined): string =>
	place?.drawn === "ended"
		? "this instance is over"
		: place?.drawn === "here"
			? "this instance marked where it is"
			: "its place not on the map";

const placeName = (place: Place): string =>
	`${place.wait ? "wait" : "step"} ${place.name}`;

const offWords = (place: PlaceOn | undefined): string | undefined =>
	place?.drawn !== "off"
		? undefined
		: place.place === undefined
			? "here now: the engine names no step or wait it is at"
			: `here now: ${placeName(place.place)}, which the map does not draw`;

export function FlowBody({
	row,
	listed,
	mapped,
	diagram,
	place,
	reached,
	fact,
}: {
	row: { readonly flow: string; readonly state: string };
	listed: boolean;
	mapped: boolean;
	diagram: FlowDiagram | undefined;
	place: PlaceOn | undefined;
	reached?: Reached | undefined;
	fact?: ReadonlySet<string> | undefined;
}) {
	const off = offWords(place);
	if (listed && !mapped)
		return (
			<div className="note-line">
				{row.flow} is not on the map: no diagram to draw.
				{off !== undefined && ` ${off}.`}
			</div>
		);
	if (diagram === undefined)
		return <div className="note-line">drawing the flow…</div>;
	return (
		<div className="pane-body inst-chart">
			{off !== undefined && <div className="fd-off">{off}</div>}
			<FlowDrawing
				diagram={diagram}
				fit
				{...(fact === undefined || fact.size === 0 ? {} : { fact })}
				{...(place?.drawn === "here"
					? { here: { nodes: place.nodes, tone: stateClass(row.state) } }
					: {})}
				{...(reached === undefined ? {} : { reached })}
			/>
			<Legend
				diagram={diagram}
				trace
				here={place?.drawn === "here"}
				fact={fact !== undefined && fact.size > 0}
				{...(reached === undefined ||
				reached.done.size + reached.unreached.size === 0
					? {}
					: {
							reached: diagram.edges.some((e) => e.kind === "segment")
								? ("segment" as const)
								: ("run" as const),
						})}
			/>
		</div>
	);
}

const RULER = 34;
const MID = 30;
const PITCH = 26;
const BELOW = 17;
const UNDER = 16;
const INBOX_LANE = 52;
const FOOT = 30;
const TAG = 76;
const COST_BAR = 120;
const CHAR = 6.6;
const INSET = 8;

const COST_LINES = 2;

const linesUnder = (bar: Bar, costed: boolean): number =>
	costed && bar.cost !== undefined
		? COST_LINES
		: bar.open && bar.until !== undefined
			? 1
			: 0;

const rowsOf = (
	bars: readonly Bar[],
	count: number,
	costed: boolean,
): { readonly mids: readonly number[]; readonly height: number } => {
	const rows = Math.max(1, count);
	const under = Array.from({ length: rows }, (_, r) =>
		Math.max(
			0,
			...bars.filter((b) => b.row === r).map((b) => linesUnder(b, costed)),
		),
	);
	const mids = [MID];
	for (let r = 1; r < rows; r++)
		mids.push((mids[r - 1] ?? MID) + PITCH + UNDER * (under[r - 1] ?? 0));
	return {
		mids,
		height: (mids[rows - 1] ?? MID) + BELOW + UNDER * (under[rows - 1] ?? 0),
	};
};

const lanesWords = (
	shown: boolean,
	count: ChildrenRead["count"] | undefined,
	drawn: number,
): string =>
	count === undefined || count.count === 0
		? ""
		: !shown
			? ", hidden: c"
			: count.more || count.count > drawn
				? `, the newest ${drawn}: ${countWords({ count: count.count - drawn, more: count.more })} more in Related`
				: "";

function useWidth(): [(at: HTMLDivElement | null) => void, number] {
	const [box, setBox] = useState<HTMLDivElement | null>(null);
	const [width, setWidth] = useState(0);
	useEffect(() => {
		if (box === null) return;
		const sized = new ResizeObserver(() => setWidth(box.clientWidth));
		sized.observe(box);
		return () => sized.disconnect();
	}, [box]);
	return [setBox, width];
}

function useBelow(): [(at: HTMLDivElement | null) => void, boolean] {
	const [box, setBox] = useState<HTMLDivElement | null>(null);
	const [below, setBelow] = useState(false);
	useEffect(() => {
		if (box === null) return;
		const look = () =>
			setBelow(box.scrollHeight - box.scrollTop - box.clientHeight > 1);
		const sized = new ResizeObserver(look);
		sized.observe(box);
		for (const part of box.children) sized.observe(part);
		box.addEventListener("scroll", look);
		return () => {
			sized.disconnect();
			box.removeEventListener("scroll", look);
		};
	}, [box]);
	return [setBox, below];
}

function Lane({
	line,
	read,
	lanes,
	chosen,
	inbox,
	facts,
	message,
	zoom,
	now,
	failures,
}: {
	line: Timeline | undefined;
	read: InstancePageRead;
	lanes: readonly InstancePageRead[];
	chosen: number | undefined;
	inbox: readonly FactRead[];
	facts: readonly FactRead[];
	message: number | undefined;
	zoom: number;
	now: boolean;
	failures: ReadonlySet<number>;
}) {
	const [measured, width] = useWidth();
	const [scroller, below] = useBelow();
	const ruler = useRef<SVGSVGElement>(null);
	if (line === undefined) return <div className="note-line">No fact.</div>;
	const { row } = read;
	const own = rowsOf(line.bars, line.rows, true);
	const { mids } = own;
	const journal = own.height;
	const from = Date.parse(line.from);
	const kin = lanes.map((lane) => {
		const laid = barsOf(lane.spans, line.share, from);
		return { lane, ...laid, ...rowsOf(laid.bars, laid.rows, false) };
	});
	const kinTop = (i: number) =>
		RULER +
		journal +
		INBOX_LANE +
		kin.slice(0, i).reduce((sum, k) => sum + k.height, 0);
	const kinHeight = kin.reduce((sum, k) => sum + k.height, 0);
	const W = Math.max(400, width - 16 - INSET) * zoom;
	const wide = W + INSET + 16;
	const H = RULER + journal + INBOX_LANE + kinHeight + FOOT;
	const x = (share: number) => INSET + share * W;
	const mid = (r: number) => RULER + (mids[r] ?? MID);
	const inboxMid = RULER + journal + INBOX_LANE / 2;
	const head = line.ticks.find((t) => t.seq === row.head);
	const pick = line.ticks.find((t) => t.seq === chosen);
	const picked = barOf(
		line.bars,
		facts.find((f) => f.seq === chosen),
	);
	const arrivals = arrivalsOf(line, inbox);
	const heights = [journal, INBOX_LANE, ...kin.map((k) => k.height)]
		.map((h) => `${h}px`)
		.join(" ");
	const ended = [row.life.end?.seq, row.life.hold?.seq];
	const crossing = [
		pick === undefined ? undefined : (["tl-guide", x(pick.left)] as const),
		head === undefined ? undefined : (["tl-head", x(head.left)] as const),
		now ? (["tl-now", x(1)] as const) : undefined,
	].filter((c) => c !== undefined);
	let breakEnd = x(0) + 70;
	let above = Number.NEGATIVE_INFINITY;
	let costEnd = Number.NEGATIVE_INFINITY;
	const sent = [-1, -1];
	return (
		<div className="pane-body tl" ref={scroller}>
			<span className="tl-corner" />
			<div className="tl-top">
				<svg
					className="tl-svg tl-ruler"
					ref={ruler}
					width={wide}
					height={RULER}
					aria-hidden="true"
				>
					<line className="tl-ax" x1={x(0)} x2={x(1)} y1={22} y2={22} />
					{[
						...line.ticks.map((t) => t.left),
						...arrivals.map((a) => a.left),
						1,
					].map((left) => (
						<line
							key={left}
							className="tl-axt"
							x1={x(left)}
							x2={x(left)}
							y1={18}
							y2={22}
						/>
					))}
					<text className="tl-axl" x={x(0)} y={12}>
						{clockOf(line.from)}
					</text>
					{line.breaks.map((b) => {
						const [from, to] = [x(b.from) + 4, x(b.to) - 4];
						if (to - from < 26) return null;
						const at = (from + to) / 2;
						const words = span(b.ms);
						const named = at - words.length * 3.2 > breakEnd + 6;
						if (named) breakEnd = at + words.length * 3.2;
						return (
							<g key={b.from}>
								<title>{`${words} drawn short`}</title>
								<path
									className="tl-brk"
									d={`M${at - 9} 26l4.6 -8l4.6 8l4.6 -8`}
								/>
								{named && (
									<text className="tl-brkl" x={at} y={12}>
										{words}
									</text>
								)}
							</g>
						);
					})}
					{crossing.map(([kind, at]) => (
						<g key={kind} className={kind}>
							<line x1={at} x2={at} y1={26} y2={RULER} />
						</g>
					))}
				</svg>
			</div>
			<div className="tl-labels" style={{ gridTemplateRows: heights }}>
				<div className="tl-lab cur">
					<span>
						<Mark state={row.state} /> {row.id.slice(row.id.indexOf(":") + 1)}
					</span>
					<span className="lowv">{row.flow} · journal</span>
				</div>
				<div className="tl-lab odd">
					<span>
						<span className="lowv">▼</span> inbox
					</span>
					<span className="lowv">signals to this instance</span>
				</div>
				{kin.map(({ lane }) => (
					<div className="tl-lab" key={lane.row.id}>
						<span>
							<Mark state={lane.row.state} />{" "}
							{lane.row.id.slice(lane.row.id.indexOf(":") + 1)}
						</span>
						<span className="lowv">
							{lane.row.flow} · child · {stateWords(lane.row)}
						</span>
					</div>
				))}
			</div>
			<div
				className="tl-scroll"
				ref={measured}
				onScroll={(e) => {
					const top = ruler.current;
					if (top !== null)
						top.style.transform = `translateX(${-e.currentTarget.scrollLeft}px)`;
				}}
			>
				<svg
					className="tl-svg tl-lanes"
					width={wide}
					height={H - RULER}
					viewBox={`0 ${RULER} ${wide} ${H - RULER}`}
					role="img"
					aria-label={`${row.id}, its timeline`}
				>
					<rect
						className="tl-band cur"
						x={0}
						y={RULER}
						width={wide}
						height={journal}
					/>
					<rect
						className="tl-band odd"
						x={0}
						y={RULER + journal}
						width={wide}
						height={INBOX_LANE}
					/>
					<line className="tl-mid" x1={0} x2={x(1)} y1={mid(0)} y2={mid(0)} />
					<line
						className="tl-mid"
						x1={0}
						x2={x(1)}
						y1={inboxMid}
						y2={inboxMid}
					/>
					{kin.map((k, i) => (
						<ChildLane
							key={k.lane.row.id}
							top={kinTop(i)}
							height={k.height}
							odd={i % 2 === 1}
							bars={k.bars}
							mids={k.mids}
							facts={k.lane.facts}
							share={line.share}
							wide={wide}
							x={x}
						/>
					))}
					{line.bars.map((b) => {
						const [left, long] = [x(b.left), Math.max(3, b.width * W)];
						const y = mid(b.row);
						const step = b.kind === "step";
						const words = step
							? `${b.open ? "▷ " : ""}${b.name}${b.attempt > 1 ? ` #${b.attempt}` : ""}`
							: `◇ ${b.name}`;
						const inside = long > words.length * CHAR + 12;
						const half = words.length * 3.1;
						const centre = Math.min(
							Math.max(left + long / 2, half),
							wide - half,
						);
						const over = !inside && b.row === 0 && centre - half > above + 6;
						if (over) above = centre + half;
						const until = b.open ? b.until : undefined;
						const remaining =
							until === undefined ? 0 : until - Date.parse(line.to);
						return (
							<g
								key={`${b.seq} ${b.attempt}`}
								className={[
									"tl-sp",
									step ? "step" : "wait",
									b.open ? "open" : "",
									b.cut ? "cut" : "",
									b.error === undefined ? "" : "failed",
									b.seq === picked ? "sel" : "",
								]
									.filter((c) => c !== "")
									.join(" ")}
							>
								<title>{b.error ?? words}</title>
								<rect
									x={left}
									y={y - (step ? 11 : 9)}
									width={long}
									height={step ? 22 : 18}
								/>
								{inside && (
									<text x={left + (step ? 6 : 7)} y={y + 4}>
										{words}
									</text>
								)}
								{over && (
									<text
										className="tiny"
										x={centre}
										y={y - 24}
										textAnchor="middle"
									>
										{words}
									</text>
								)}
								{until !== undefined && (
									<text
										className="small lowt"
										x={left + long - 4}
										y={y + 24}
										textAnchor="end"
									>
										until {clockOf(new Date(until).toISOString())}
										{remaining > 0 && ` · in ${span(remaining)}`}
									</text>
								)}
								{b.cost !== undefined &&
									(() => {
										const [first, second] = costLines(b.cost);
										const centre = left + long / 2;
										const reach = Math.max(first.length, second.length) * CHAR;
										const at = Math.max(
											0,
											Math.min(centre - 6, wide - 8 - reach),
										);
										if (at <= costEnd + 10)
											return (
												<line
													className="tl-cost-mute"
													x1={centre}
													x2={centre}
													y1={y + 11}
													y2={y + 16}
												/>
											);
										costEnd = at + reach;
										const tokens = Math.max(1, b.cost.input + b.cost.output);
										const inWide = (b.cost.input / tokens) * COST_BAR;
										return (
											<g className="tl-cost">
												<line x1={centre} x2={centre} y1={y + 11} y2={y + 16} />
												<text className="small" x={at} y={y + 27}>
													{first}
												</text>
												<rect
													className="tin"
													x={at}
													y={y + 31}
													width={inWide}
													height={3}
												/>
												<rect
													className="tout"
													x={at + inWide + 1}
													y={y + 31}
													width={(b.cost.output / tokens) * COST_BAR}
													height={3}
												/>
												<text className="small lowt" x={at} y={y + 45}>
													{second}
												</text>
											</g>
										);
									})()}
							</g>
						);
					})}
					{line.ticks.map((t) => {
						const tone = failures.has(t.seq)
							? " bad"
							: ended.includes(t.seq)
								? ` ${stateClass(row.state)}`
								: "";
						return (
							<rect
								key={t.seq}
								className={`tl-tick${tone}${t.seq === chosen ? " sel" : ""}`}
								x={x(t.left) - 2}
								y={mid(0) - 20}
								width={4}
								height={4}
							/>
						);
					})}
					{wiresOf(facts, arrivals).map((w) => {
						const from = arrivals.find((a) => a.seq === w.message);
						const to = line.ticks.find((t) => t.seq === w.fact);
						return from === undefined || to === undefined ? null : (
							<path
								key={`wire ${w.fact}`}
								className={`tl-wire${w.message === message || w.fact === chosen ? " sel" : ""}`}
								d={`M${x(from.left)} ${inboxMid - 12}L${x(to.left)} ${mid(0) + 9}`}
							/>
						);
					})}
					{arrivals.map((a) => {
						const at = x(a.left);
						const words = `${a.name ?? "message"} ← ${(a.from ?? "(no party)").split(":").at(-1)}`;
						const long = words.length * CHAR;
						const y = a.row === 0 ? inboxMid - 2 : inboxMid + 14;
						const after = (sent[a.row] ?? -1) + 8;
						const right = at + 7 + long <= x(1) && at + 7 > after;
						const where = right ? at + 7 : at - 7 - long;
						const drawn = right || (where >= 0 && where > after);
						if (drawn) sent[a.row] = where + long;
						return (
							<g
								key={a.seq}
								className={a.seq === message ? "tl-sig sel" : "tl-sig"}
							>
								<title>{`#${a.seq} from ${a.from ?? "(no party)"}`}</title>
								<path d={`M${at} ${inboxMid - 12}l0 18m-5 -6l5 6l5 -6`} />
								{drawn && (
									<text className="small" x={where} y={y}>
										{words}
									</text>
								)}
							</g>
						);
					})}
					{pick !== undefined && (
						<g className="tl-guide">
							<line x1={x(pick.left)} x2={x(pick.left)} y1={26} y2={H - 6} />
							<rect
								x={x(pick.left) - 7}
								y={mid(0) - 25}
								width={14}
								height={14}
							/>
						</g>
					)}
					{head !== undefined && (
						<HeadLine
							at={x(head.left)}
							H={H}
							W={x(1)}
							now={now}
							seq={row.head}
						/>
					)}
					{now && (
						<g className="tl-now">
							<line x1={x(1)} x2={x(1)} y1={26} y2={H - 26} />
							<text x={x(1) - 4} y={H - 10} textAnchor="end">
								now {clockOf(line.to)}
							</text>
						</g>
					)}
				</svg>
			</div>
			{below && (
				<div className="tl-more">
					<span>↓ more below</span>
				</div>
			)}
		</div>
	);
}

function ChildLane({
	top,
	height,
	odd,
	bars,
	mids,
	facts,
	share,
	wide,
	x,
}: {
	top: number;
	height: number;
	odd: boolean;
	bars: readonly Bar[];
	mids: readonly number[];
	facts: readonly FactRead[];
	share: (at: number) => number;
	wide: number;
	x: (share: number) => number;
}) {
	const mid = (r: number) => top + (mids[r] ?? MID);
	let above = Number.NEGATIVE_INFINITY;
	return (
		<g className="tl-child">
			{odd && (
				<rect
					className="tl-band odd"
					x={0}
					y={top}
					width={wide}
					height={height}
				/>
			)}
			<line className="tl-mid" x1={0} x2={x(1)} y1={mid(0)} y2={mid(0)} />
			{bars.map((b) => {
				const left = x(b.left);
				const long = Math.max(3, x(b.left + b.width) - left);
				const y = mid(b.row);
				const step = b.kind === "step";
				const words = step
					? `${b.name}${b.attempt > 1 ? ` #${b.attempt}` : ""}`
					: `◇ ${b.name}`;
				return (
					<g
						key={`${b.seq} ${b.attempt}`}
						className={[
							"tl-sp",
							step ? "step" : "wait",
							b.open ? "open" : "",
							b.error === undefined ? "" : "failed",
						]
							.filter((c) => c !== "")
							.join(" ")}
					>
						<title>{b.error ?? words}</title>
						<rect
							x={left}
							y={y - (step ? 11 : 9)}
							width={long}
							height={step ? 22 : 18}
						/>
						{long > words.length * CHAR + 12 ? (
							<text x={left + (step ? 6 : 7)} y={y + 4}>
								{words}
							</text>
						) : (
							b.row === 0 &&
							left + long / 2 - words.length * 3.1 > above + 6 &&
							(() => {
								above = left + long / 2 + words.length * 3.1;
								return (
									<text
										className="tiny"
										x={left + long / 2}
										y={y - 24}
										textAnchor="middle"
									>
										{words}
									</text>
								);
							})()
						)}
					</g>
				);
			})}
			{facts.map((f) => (
				<rect
					key={f.seq}
					className="tl-tick"
					x={x(share(Date.parse(f.recordedAt))) - 2}
					y={mid(0) - 17}
					width={4}
					height={4}
				/>
			))}
		</g>
	);
}

function CostPane({
	alone,
	withChildren,
}: {
	alone: CostRead;
	withChildren: CostRead;
}) {
	const most = Math.max(
		1,
		...withChildren.models.map((m) => m.input + m.output),
	);
	return (
		<section className="pane inst-cost" aria-label="its cost">
			<div className="pane-head">
				<span className="title">Cost</span>
				<span className="meta">from each ask's recorded cost</span>
			</div>
			<div className="pane-body">
				<div className="kv-grid">
					<span className="label">this instance</span>
					<span>{spendWords(alone, alone.more)}</span>
					<span className="label">with children</span>
					<span>{spendWords(withChildren, withChildren.more)}</span>
				</div>
				{withChildren.models.map((m) => {
					const share = `${((m.input + m.output) / most) * 100}%`;
					return (
						<div className="mbar" key={m.model}>
							<span>{m.model}</span>
							<span className="lowv">
								{m.calls} ask{m.calls === 1 ? "" : "s"}
							</span>
							<span className="v">
								{creditsWords(m.credits, withChildren.more)} cr
							</span>
							<i style={{ width: share }} />
						</div>
					);
				})}
				{withChildren.unpriced > 0 && (
					<div className="note-line">
						{withChildren.unpriced} unpriced, not counted
					</div>
				)}
				{withChildren.calls === 0 && (
					<div className="note-line">No ask completed.</div>
				)}
			</div>
		</section>
	);
}

function HeadLine({
	at,
	H,
	W,
	now,
	seq,
}: {
	at: number;
	H: number;
	W: number;
	now: boolean;
	seq: number;
}) {
	const left = at - TAG - 1 >= 0 ? at - TAG - 1 : at + 1;
	const top = now && left + TAG > W - 100 && left < W ? H - 44 : H - 22;
	return (
		<g className="tl-head">
			<line x1={at} x2={at} y1={26} y2={H - 6} />
			<rect x={left} y={top} width={TAG} height={16} />
			<text x={left + 6} y={top + 12}>
				HEAD {seq}
			</text>
		</g>
	);
}

function Chosen({
	fact,
	now,
	wait,
}: {
	fact: FactRead;
	now: number;
	wait?: SpanRead | undefined;
}) {
	const words = factSays(fact, now);
	const until = fact.payload.until;
	return (
		<div className="pane-body">
			<div className="fact-kind">{kindWords(fact)}</div>
			{words !== undefined && <div className="fact-words">{words}</div>}
			<Pairs
				pairs={[
					["at", clockOf(fact.recordedAt, true)],
					["seq", String(fact.seq)],
					...(typeof fact.payload.from === "string"
						? [["from", fact.payload.from] as [string, string]]
						: []),
					["version", String(fact.version)],
				]}
			/>
			{wait !== undefined && (
				<div className="fact-wait">
					<span className="label">the wait</span>
					<Pairs
						pairs={[
							[
								"waits for",
								typeof fact.payload.name === "string" ? fact.payload.name : "–",
							],
							[
								"deadline",
								typeof until === "number"
									? clockOf(new Date(until).toISOString(), true)
									: "none in the fact",
							],
							[
								"ended",
								wait.end === undefined
									? `open · ${span(now - Date.parse(wait.start))} so far`
									: clockOf(wait.end, true),
							],
						]}
					/>
				</div>
			)}
			<div className="fact-payload">
				<span className="label">payload</span>
				<pre className="inst-payload">
					{JSON.stringify(fact.payload, null, 2)}
				</pre>
			</div>
		</div>
	);
}
