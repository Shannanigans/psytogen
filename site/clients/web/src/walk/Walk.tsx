import {
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useLocation } from "react-router";
import { Coloured } from "../docs/Code.tsx";
import { Word } from "../docs/Word.tsx";
import { MapView } from "../hero/MapView.tsx";
import { CARDS } from "../hero/map.ts";
import { type Bound, usePageKeys } from "../keys/bound.ts";
import { cropOf, STEPS, WALK, WAY } from "./steps.ts";

const LAYERS: readonly {
	readonly name: string;
	readonly says: ReactNode;
	readonly gives: ReactNode;
}[] = [
	{
		name: "Client",
		says: (
			<>
				The <Word id="client">client</Word> is the app in the browser. This page
				asks the server for the order named in its address.
			</>
		),
		gives:
			"Psytogen reads which parts of the server each page calls. Before you change one of them, the map shows every page that depends on it.",
	},
	{
		name: "Surface",
		says: (
			<>
				A <Word id="surface">surface</Word> is a way in to the server. This one
				asks only that the caller is signed in, and it hands the call to a
				service.
			</>
		),
		gives:
			"You can offer the same service to an AI agent, over HTTP or as a command. You do not write the logic or the access rule again.",
	},
	{
		name: "Service",
		says: (
			<>
				A <Word id="service">service</Word> does the work and decides access.
				This one refuses everyone but the order's owner and an admin, and then
				it loads the order.
			</>
		),
		gives: (
			<>
				The map shows who each service lets in. When somebody changes that rule,{" "}
				<code>psytogen diff</code> lists every service that it affects.
			</>
		),
	},
	{
		name: "Repository",
		says: (
			<>
				A <Word id="repository-function">repository function</Word> is how a
				service reaches stored data. This one reads the order's history and
				works out how it stands now.
			</>
		),
		gives:
			"The map connects each table to every service, surface and page that uses it. It can do this because a service reaches a table only through a function like this one.",
	},
	{
		name: "Storage",
		says: (
			<>
				Storage is a PostgreSQL database. It keeps one row for each thing that
				happened to an order, and this is the shape of the first row.
			</>
		),
		gives:
			"A change to an order adds a row and does not overwrite one. A report that you add next year can cover every change since the first order.",
	},
];

const LAST = STEPS.length - 1;

export function Walk() {
	const [at, setAt] = useState(0);
	const [used, setUsed] = useState(false);
	const box = useRef<HTMLElement>(null);
	const location = useLocation();
	const show = (step: number) => {
		setUsed(true);
		setAt(Math.max(0, Math.min(step, LAST)));
	};
	const go = useCallback(() => {
		box.current?.scrollIntoView({ block: "start" });
		box.current?.focus({ preventScroll: true });
	}, []);

	useEffect(() => {
		if (location.hash === `#${WALK}`) go();
	}, [location, go]);
	usePageKeys(
		useMemo(
			(): readonly Bound[] => [
				{ press: "w", help: "walk one request", run: go },
			],
			[go],
		),
	);

	const walked = (event: KeyboardEvent) => {
		const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
		const held =
			event.metaKey || event.altKey || event.ctrlKey || event.shiftKey;
		if (by === undefined || held) return;
		event.preventDefault();
		show(at + by);
	};

	return (
		<section
			className="walk"
			id={WALK}
			aria-labelledby="walk-title"
			ref={box}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: the arrows walk its steps
			tabIndex={0}
			onKeyDown={walked}
		>
			<h2 id="walk-title">
				Someone opens an order: follow the request across the map
			</h2>
			<div className="walk-map" style={cropOf(at)}>
				<MapView made={false} selected={undefined} way={WAY} at={at} />
			</div>
			<div className="walk-says">
				<div className="walk-controls">
					<ol className="cut">
						{LAYERS.map(({ name }, i) => (
							<li key={name}>
								<button
									type="button"
									className={i < at ? "passed" : undefined}
									aria-current={i === at ? "step" : undefined}
									onClick={() => show(i)}
								>
									<b>{i + 1}</b> {name}
								</button>
							</li>
						))}
					</ol>
					<div>
						<button
							type="button"
							aria-disabled={at === 0}
							onClick={() => show(at - 1)}
						>
							← Previous
						</button>
						<button
							type="button"
							className={at === LAST ? undefined : "next"}
							onClick={() => show(at === LAST ? 0 : at + 1)}
						>
							{at === LAST ? (
								"Start again"
							) : (
								<>
									Next <span className={used ? undefined : "nudge"}>→</span>
								</>
							)}
						</button>
					</div>
				</div>
				<div className="walk-steps" aria-live="polite">
					{STEPS.map(({ card, file, code }, i) => (
						<article key={file} className={i === at ? "now" : undefined}>
							<h3>
								{LAYERS[i]?.name} <code>{CARDS[card]?.name}</code>
							</h3>
							<p>{LAYERS[i]?.says}</p>
							<p className="gives">{LAYERS[i]?.gives}</p>
							<figure className="cut">
								<figcaption>{file}</figcaption>
								<Coloured source={code} />
							</figure>
						</article>
					))}
				</div>
				<p className="walk-end">
					Every project keeps its code in these same layers, and each layer is
					written in one way. That is how Psytogen can read the code and draw
					this map.
				</p>
			</div>
		</section>
	);
}
