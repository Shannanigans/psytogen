import { useEffect, useRef, useState } from "react";
import { type Find, narrowed } from "./bound.ts";

function Marked({ text, at }: { text: string; at: readonly number[] }) {
	return (
		<span className="what">
			{[...text].map((letter, i) =>
				at.includes(i) ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: a letter is its place
					<mark key={i}>{letter}</mark>
				) : (
					letter
				),
			)}
		</span>
	);
}

export function Palette({ find, close }: { find: Find; close: () => void }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [query, setQuery] = useState("");
	const [moved, setMoved] = useState(0);
	const { shown, matching } = narrowed(find.rows, query);
	const at = Math.max(0, Math.min(moved, shown.length - 1));
	useEffect(() => dialog.current?.showModal(), []);
	useEffect(() => {
		dialog.current
			?.querySelectorAll("[role=option]")
			[at]?.scrollIntoView({ block: "nearest" });
	}, [at]);
	const run = (i: number) => {
		const row = shown[i]?.row;
		if (row === undefined) return;
		dialog.current?.close();
		row.run();
	};
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: a click outside closes it, as esc does
		<dialog
			className="palette"
			aria-label={find.placeholder}
			ref={dialog}
			onClose={close}
			onClick={(event) => {
				if (event.target === dialog.current) dialog.current.close();
			}}
		>
			<div className="ask">
				<span aria-hidden="true">›</span>
				<input
					autoFocus
					role="combobox"
					aria-expanded="true"
					aria-controls="palette-rows"
					aria-activedescendant={
						shown.length === 0 ? undefined : `palette-${at}`
					}
					aria-label={find.placeholder}
					placeholder={find.placeholder}
					spellCheck={false}
					autoComplete="off"
					value={query}
					onChange={(event) => {
						setQuery(event.target.value);
						setMoved(0);
					}}
					onKeyDown={(event) => {
						if (event.key === "ArrowDown")
							setMoved(Math.min(at + 1, shown.length - 1));
						else if (event.key === "ArrowUp") setMoved(Math.max(at - 1, 0));
						else if (event.key === "Enter") run(at);
						else return;
						event.preventDefault();
					}}
				/>
			</div>
			<div className="list" role="listbox" id="palette-rows">
				{shown.length === 0 && <p className="none">Nothing matches</p>}
				{shown.map(({ row, at: marks }, i) => (
					<div key={`${row.group} ${row.kind} ${row.label} ${row.hint}`}>
						{query.trim() === "" && row.group !== shown[i - 1]?.row.group && (
							<p className="label">{row.group}</p>
						)}
						<button
							type="button"
							role="option"
							id={`palette-${i}`}
							tabIndex={-1}
							aria-selected={i === at}
							onClick={() => run(i)}
						>
							<span className="kind">{row.kind}</span>
							<Marked text={row.label} at={marks} />
							<span className="hint">{row.hint}</span>
						</button>
					</div>
				))}
			</div>
			<p className="ends">
				<span>
					<kbd>↑</kbd> <kbd>↓</kbd> move
				</span>
				<span>
					<kbd>⏎</kbd> open
				</span>
				<span>
					<kbd>esc</kbd> close
				</span>
				<span className="count">
					{matching} of {find.rows.length}
				</span>
			</p>
		</dialog>
	);
}
