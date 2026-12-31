import { type ReactNode, useEffect, useState } from "react";
import { type Answered, inner, readOf, said } from "../reading.js";
import type { DatabaseRead, ProjectPage } from "../reads.js";
import { queryOf } from "./addresses.js";
import { useEvents, useJournal, useRead, useWhere } from "./served.js";

export function useProjectPage<Row extends { readonly id: string }>(
	read: "users" | "agents",
) {
	const where = useWhere();
	const { changes } = useEvents();
	const journal = useJournal();
	const tick = changes + journal;
	const [befores, setBefores] = useState<readonly string[]>([]);
	const [pick, setPick] = useState(0);
	const before = befores.at(-1);
	const database = readOf(useRead<DatabaseRead>(where, tick, ["database"]));
	const answering = database?.database === "answering";
	const page = inner(
		useRead<Answered<ProjectPage<Row>>>(
			where,
			answering ? tick : -1,
			answering ? [read] : undefined,
			queryOf({ before }),
		),
	);
	const listed = readOf(page);
	const rows = listed?.rows ?? [];
	const at = Math.min(pick, Math.max(0, rows.length - 1));
	const later = () => {
		if (listed?.next == null) return;
		setBefores([...befores, listed.next]);
		setPick(0);
	};
	const earlier = (last: boolean) => {
		if (befores.length === 0) return;
		setBefores(befores.slice(0, -1));
		setPick(last ? Number.MAX_SAFE_INTEGER : 0);
	};
	useEffect(() => {
		if (pick > rows.length - 1 && rows.length > 0) {
			setPick((now) => Math.min(now, rows.length - 1));
		}
	}, [pick, rows.length]);
	return {
		where,
		tick,
		database,
		answering,
		page,
		listed,
		rows,
		at,
		chosen: rows[at],
		befores,
		setPick,
		later,
		earlier,
		up: () => (at === 0 ? earlier(true) : setPick(at - 1)),
		down: () => (at >= rows.length - 1 ? later() : setPick(at + 1)),
	};
}

export type ProjectPaging<Row extends { readonly id: string }> = ReturnType<
	typeof useProjectPage<Row>
>;

export function ProjectList<Row extends { readonly id: string }>({
	paging,
	title,
	order,
	lists,
	cols,
	head,
	cells,
	rowClass,
	empty,
	none,
	after,
	holds,
	pages,
}: {
	paging: ProjectPaging<Row>;
	title: string;
	order: string;
	lists: string;
	cols: string;
	head: ReactNode;
	cells: (row: Row) => ReactNode;
	rowClass?: (row: Row) => string | undefined;
	empty: ReactNode;
	none: string;
	after: string;
	holds: string;
	pages: readonly [string, string];
}) {
	const { database, answering, page, listed, rows, at, befores } = paging;
	return (
		<section className="pane party-list focused">
			<div className="pane-head">
				<span className="title">{title}</span>
				<span className="meta">
					{listed === undefined ? order : `${rows.length} shown · ${order}`}
				</span>
			</div>
			{!answering ? (
				<div className="note-line">
					{database === undefined
						? "reading the database…"
						: "line" in database
							? database.line
							: "the code states no journal"}
				</div>
			) : (
				said(page, {
					reading: () => <div className="note-line">reading the {lists}…</div>,
					failed: (line) => (
						<>
							<div className="note-line red">{line}</div>
							<div className="note-line">
								The project's own read decides who may list its {lists}:
								psytogen view --by user:&lt;id&gt; runs it as that person.
							</div>
						</>
					),
					read: () => undefined,
				})
			)}
			{listed !== undefined && (
				<div className="pane-body">
					<div className={`row head ${cols}`}>{head}</div>
					{rows.length === 0 && befores.length === 0 && empty}
					{rows.length === 0 && befores.length > 0 && (
						<div className="note-line">{after}</div>
					)}
					{rows.map((row, i) => (
						<button
							type="button"
							key={row.id}
							className={[
								"row",
								cols,
								rowClass?.(row),
								i === at ? "sel" : undefined,
							]
								.filter((each) => each !== undefined)
								.join(" ")}
							aria-current={i === at ? "true" : undefined}
							onClick={() => paging.setPick(i)}
						>
							{cells(row)}
						</button>
					))}
				</div>
			)}
			{listed !== undefined && (
				<div className="pane-foot">
					<span className="dimv">
						{rows.length === 0 && befores.length === 0
							? none
							: `${rows.length} shown · ${holds}`}
					</span>
					<span className="pager">
						<button
							type="button"
							className="press"
							disabled={befores.length === 0}
							onClick={() => paging.earlier(false)}
						>
							{pages[0]}
						</button>
						<button
							type="button"
							className="press"
							disabled={listed.next === null}
							onClick={paging.later}
						>
							{pages[1]}
						</button>
					</span>
				</div>
			)}
		</section>
	);
}
