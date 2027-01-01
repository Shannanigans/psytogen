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

const LAYERS: readonly { readonly name: string; readonly says: ReactNode }[] = [
	{
		name: "Client",
		says: (
			<>
				The <Word id="client">client</Word> is the app in the browser: this page
				asks the server for the order named in its address.
			</>
		),
	},
	{
		name: "Surface",
		says: (
			<>
				A <Word id="surface">surface</Word> is a way in to the server: this one
				asks only that the caller is signed in, then hands the call to a
				service.
			</>
		),
	},
	{
		name: "Service",
		says: (
			<>
				A <Word id="service">service</Word> does the work and decides access:
				this one refuses everyone but the order's owner and an admin, then loads
				the order.
			</>
		),
	},
	{
		name: "Repository",
		says: (
			<>
				A <Word id="repository-function">repository function</Word> is how a
				service reaches stored data: this one reads the order's history and
				works out how it stands now.
			</>
		),
	},
	{
		name: "Storage",
		says: (
			<>
				Storage is a PostgreSQL database, where an order is one row for each
				thing that happened to it: this is the shape of the first, its creation.
			</>
		),
	},
];

const LAST = STEPS.length - 1;

export function Walk() {
	const [at, setAt] = useState(0);
	const box = useRef<HTMLElement>(null);
	const location = useLocation();
	const move = (by: number) =>
		setAt((now) => Math.max(0, Math.min(now + by, LAST)));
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
		move(by);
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
									onClick={() => setAt(i)}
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
							onClick={() => move(-1)}
						>
							← Previous
						</button>
						<button
							type="button"
							aria-disabled={at === LAST}
							onClick={() => move(1)}
						>
							Next →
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
							<figure className="cut">
								<figcaption>{file}</figcaption>
								<Coloured source={code} />
							</figure>
						</article>
					))}
				</div>
				<p className="walk-end">
					Every project keeps its code in these same layers, each written one
					way, so Psytogen can read the code and draw this map from it.
				</p>
			</div>
		</section>
	);
}
