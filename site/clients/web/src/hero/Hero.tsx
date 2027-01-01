import { useCallback, useMemo, useRef, useState } from "react";
import { Word } from "../docs/Word.tsx";
import { type Bound, usePageKeys } from "../keys/bound.ts";
import { marked } from "../marked.ts";
import { Wordmark } from "../Wordmark.tsx";
import { MapView } from "./MapView.tsx";
import {
	type Arrow,
	AT_REST,
	CARDS,
	CHANGE,
	cardTowards,
	DIFF,
	isCode,
	kindOf,
	PROJECT,
	rowsOf,
	START,
	saysOf,
} from "./map.ts";

const [REMOVED = "", ADDED = ""] = CHANGE.lines;

/** The first change waits for the map to be drawn; one asked for does not. */
const WAITS = "1.9s";

function Panel({ card, made }: { card: number | undefined; made: boolean }) {
	const chosen = card === undefined ? undefined : CARDS[card];
	const rows = chosen === undefined ? AT_REST : rowsOf(chosen, made);
	const says = chosen === undefined ? undefined : saysOf(chosen);
	return (
		<aside className="hud" aria-label="The map's figures" aria-live="polite">
			<p className="hd">
				<b>{chosen?.name ?? PROJECT}</b>
				<span>{chosen === undefined ? "Map" : kindOf(chosen)}</span>
			</p>
			{says !== undefined && <p className="does">{says}</p>}
			<dl>
				{rows.map(([name, value]) => (
					<div key={name}>
						<dt>{name}</dt>
						<dd title={value}>{isCode(name) ? <code>{value}</code> : value}</dd>
					</div>
				))}
			</dl>
		</aside>
	);
}

function Readout({ made, toggle }: { made: boolean; toggle: () => void }) {
	return (
		<div className="cut chg">
			<div className="bar">
				<span>
					<bdi>{CHANGE.file}</bdi>
				</span>
				<button type="button" onClick={toggle}>
					{made ? "Undo the change" : "Make the change"}
				</button>
			</div>
			<pre>
				<div key={`after ${made}`} aria-hidden={!made} aria-live="polite">
					<div className="minus">
						<i>-</i> {REMOVED.slice(1)}
					</div>
					<div className="plus step" style={{ "--n": 0 } as object}>
						+ {ADDED.slice(1)}
					</div>
					<div className="cmdl step" style={{ "--n": 2 } as object}>
						$ psytogen {DIFF.command}
					</div>
					{DIFF.lines.map((line, i) => (
						<div
							key={line}
							className={line.startsWith("~") ? "chgd step" : "step"}
							style={{ "--n": 3 + i } as object}
						>
							{marked(line)}
						</div>
					))}
				</div>
				<div className="whole" aria-hidden={made}>
					{CHANGE.before.map((line, i) => (
						<div
							// biome-ignore lint/suspicious/noArrayIndexKey: the lines of a file, never reordered
							key={i}
							className={line === REMOVED.slice(1) ? "due" : undefined}
						>
							{line === "" ? " " : line}
						</div>
					))}
				</div>
			</pre>
		</div>
	);
}

function StartCommand({
	command,
	said,
	copy,
}: {
	command: React.RefObject<HTMLElement | null>;
	said: string;
	copy: () => void;
}) {
	return (
		<div className="go">
			<code ref={command}>
				<span>{START.slice(0, START.indexOf(" new "))}</span>{" "}
				<span>{START.slice(START.indexOf("new "))}</span>
			</code>
			<button type="button" onClick={copy} aria-live="polite">
				{said}
			</button>
		</div>
	);
}

export function Hero() {
	const [made, setMade] = useState(true);
	const [asked, setAsked] = useState(false);
	const [card, setCard] = useState<number>();
	const [said, setSaid] = useState("Copy");
	const box = useRef<HTMLDivElement>(null);
	const command = useRef<HTMLElement>(null);

	const toggle = useCallback(() => {
		setAsked(true);
		setMade((now) => !now);
	}, []);
	const copy = useCallback(async () => {
		let word = "Copied";
		try {
			await navigator.clipboard.writeText(START);
		} catch {
			word = "Selected";
			if (command.current) getSelection()?.selectAllChildren(command.current);
		}
		setSaid(word);
		setTimeout(() => setSaid("Copy"), 1600);
	}, []);

	usePageKeys(
		useMemo(
			(): readonly Bound[] => [
				{ press: "u", help: "undo or redo", run: toggle },
				{ press: "y", help: "copy command", run: copy },
				{
					press: "m",
					help: "map, then arrows",
					run: () => box.current?.focus(),
				},
			],
			[toggle, copy],
		),
		useMemo(
			() => ({
				placeholder: "Find a card by name",
				rows: CARDS.map((each, i) => ({
					group: "Cards",
					kind: each.title,
					label: each.name,
					hint: each.module ?? "",
					run: () => {
						box.current?.focus();
						setCard(i);
					},
				})),
			}),
			[],
		),
	);

	return (
		<div
			className="hero"
			style={{ "--start": asked ? "0s" : WAITS } as React.CSSProperties}
		>
			{/* biome-ignore lint/a11y/useSemanticElements: no element is a map walked by arrows */}
			<div
				className="map-box"
				role="group"
				aria-label={`The observatory's map of ${PROJECT}: its web client, then the platform and the modules Auth, Order and Journal, crossed by surfaces, services, repositories and storage`}
				ref={box}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: the arrows walk its cards
				tabIndex={0}
				onPointerOver={(event) => {
					const over = (event.target as Element).closest("[data-card]");
					setCard(
						over === null ? undefined : Number(over.getAttribute("data-card")),
					);
				}}
				onPointerLeave={({ pointerType }) => {
					if (pointerType !== "touch") setCard(undefined);
				}}
				onBlur={() => setCard(undefined)}
				onKeyDown={(event) => {
					const key = event.key.toLowerCase();
					if (key === "escape") {
						setCard(undefined);
						box.current?.blur();
					} else if (/^arrow/.test(key) && !event.metaKey && !event.altKey) {
						event.preventDefault();
						setCard((at) => cardTowards(at ?? -1, key as Arrow));
					}
				}}
			>
				<MapView made={made} selected={card} />
			</div>
			<div className="beside">
				<Panel card={card} made={made} />
				<div className="side">
					<Readout made={made} toggle={toggle} />
					<p className="wmk">
						<span className="unseen">Psytogen</span>
						<Wordmark />
					</p>
					<p className="org">
						<b>SY-toh-jen</b>
						<span>psy · cyto · gen = mind · cell · generator</span>
					</p>
					<h1>
						<span>Agents get harnesses, </span>
						<span>engineers get observatories.</span>
					</h1>
					<p className="about">
						Psytogen is a TypeScript stack for building agentic systems and an{" "}
						<Word id="observatory-page">observatory</Word> for understanding
						them. Every project is built in a structured way, so its{" "}
						<Word id="flow">flows</Word>, services, pages and data are read from
						the code and drawn on one <Word id="map">map</Word>.
					</p>
					<StartCommand command={command} said={said} copy={copy} />
				</div>
			</div>
		</div>
	);
}
