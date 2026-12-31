import { useEffect, useMemo } from "react";
import { type Reading, readOf, said } from "../reading.js";
import type { DatabasePlace, WorktreeRow } from "../reads.js";
import { type Where, whereOf } from "./addresses.js";
import { faces, held, keyOf, pressFaces } from "./keys.js";
import { useRead } from "./served.js";
import { drawsAct } from "./source.js";

export const useWorktrees = (
	project: string,
	asked: number,
): Reading<readonly WorktreeRow[]> =>
	useRead<readonly WorktreeRow[]>(
		useMemo(() => whereOf(project), [project]),
		asked,
		drawsAct("watching") ? ["worktrees"] : undefined,
	);

export const watchedAt = (rows: readonly WorktreeRow[], where: Where): number =>
	rows.findIndex((r) =>
		where.worktree === undefined
			? r.checkout === "here"
			: r.id === where.worktree,
	);

export const searchFor = (row: WorktreeRow): string | undefined =>
	row.checkout === "gone"
		? undefined
		: row.checkout === "here"
			? ""
			: `?worktree=${encodeURIComponent(row.id)}`;

const called = (row: WorktreeRow): string => row.branch ?? row.name;

const database = (row: WorktreeRow): string => {
	const d = row.database;
	if (d.named === "none") return "none in its .env";
	if (d.named === "not a URL") return "DATABASE_URL is not a URL";
	return d.name;
};

export const place = (d: DatabasePlace) =>
	`${d.host === "" ? "a local socket" : d.host}${d.port === "" ? "" : `:${d.port}`}/${d.name}`;

export function WatchingRead({
	rows,
	where,
	open,
}: {
	rows: Reading<readonly WorktreeRow[]>;
	where: Where;
	open: () => void;
}) {
	const listed = readOf(rows);
	const at = listed === undefined ? -1 : watchedAt(listed, where);
	const row = listed?.[at];
	return (
		<button
			type="button"
			className={listed !== undefined && row === undefined ? "ro warn" : "ro"}
			data-key={keyOf("watching")}
			title={`the worktree watched · ${faces(keyOf("watching")).join(" ")}`}
			onClick={open}
		>
			<span className="label">Watching</span>
			<span className="val">
				{row === undefined ? (
					listed === undefined ? (
						"—"
					) : (
						"a worktree git does not list"
					)
				) : (
					<>
						<span
							className={row.database.named === "located" ? "pip" : "pip off"}
						/>
						{called(row)} · {database(row)}
					</>
				)}
			</span>
		</button>
	);
}

export function WorktreesDialog({
	project,
	rows,
	where,
	at,
	choose,
	close,
}: {
	project: string;
	rows: Reading<readonly WorktreeRow[]>;
	where: Where;
	at: number;
	choose: (row: WorktreeRow) => void;
	close: () => void;
}) {
	useEffect(() => {
		document
			.querySelector(".worktrees .pick.sel")
			?.scrollIntoView({ block: "nearest" });
	});
	useEffect(() => {
		const away = (e: MouseEvent) => {
			if (
				!(e.target instanceof Element) ||
				e.target.closest(".worktrees") === null
			)
				close();
		};
		document.addEventListener("mousedown", away);
		return () => document.removeEventListener("mousedown", away);
	}, [close]);
	const listed = readOf(rows) ?? [];
	const watched = watchedAt(listed, where);
	const foot = held("worktrees").filter((k) => k.bar !== undefined);
	const bars = [...new Set(foot.map((k) => k.bar))].map((bar) => ({
		bar,
		kbds: pressFaces(
			foot.filter((k) => k.bar === bar).flatMap((k) => k.press.slice(0, 1)),
		),
	}));
	return (
		<div className="scrim">
			<div
				className="canopy wide worktrees"
				role="dialog"
				aria-label="Watching"
			>
				<div className="pane-head">
					<span className="title">Watching</span>
					<span className="meta">
						{listed.length} worktrees of {project}
					</span>
				</div>
				<div className="note">
					The worktree every screen is read from. The list is what{" "}
					<span className="v">git worktree list</span> gives; each worktree's
					database is the <span className="v">DATABASE_URL</span> in its own{" "}
					<span className="v">.env</span>, named by its host, port and name
					alone, and never connected to.
				</div>
				{said(rows, {
					reading: () => null,
					failed: (line) => <div className="note-line">{line}</div>,
					read: () => (
						<div className="pick worktree head-row">
							<span />
							<span className="label">worktree</span>
							<span className="label">branch</span>
							<span className="label">database</span>
						</div>
					),
				})}
				<div className="list" role="listbox" aria-label="the worktrees">
					{listed.map((row, i) => (
						<button
							type="button"
							key={row.id}
							role="option"
							aria-selected={i === at}
							aria-disabled={row.checkout === "gone"}
							className={`pick worktree${i === at ? " sel" : ""}${row.checkout === "gone" ? " gone" : ""}`}
							onClick={() => choose(row)}
						>
							<span className="on">{i === watched ? "●" : ""}</span>
							<span className="two">
								<span className="v" title={row.name}>
									{row.name}
								</span>
								<small>
									{[
										i === watched ? "watched now" : "",
										row.checkout === "here" ? "psytogen view runs here" : "",
										row.checkout === "gone" ? "its directory is gone" : "",
										row.locked ? "locked" : "",
									]
										.filter((w) => w !== "")
										.join(" · ")}
								</small>
							</span>
							<span className="two">
								<span title={row.branch ?? undefined}>
									{row.branch ?? "detached"}
								</span>
								<small>{row.head ?? ""}</small>
							</span>
							{row.database.named === "located" ? (
								<span className="two">
									<span title={place(row.database)}>{place(row.database)}</span>
									<small
										className={
											row.database.shared.length > 0 ? "am" : undefined
										}
									>
										{row.database.shared.length > 0
											? `shared with ${row.database.shared.join(", ")}`
											: "from its own .env"}
									</small>
								</span>
							) : (
								<span className="two">
									<span className="lowv">
										{row.database.named === "none"
											? "no database"
											: "DATABASE_URL is not a URL"}
									</span>
									<small>in its own .env</small>
								</span>
							)}
						</button>
					))}
				</div>
				<div className="foot">
					{bars.map(({ bar, kbds }) => (
						<span key={bar}>
							{kbds.map((kbd) => (
								<kbd key={kbd}>{kbd}</kbd>
							))}{" "}
							{bar}
						</span>
					))}
				</div>
			</div>
		</div>
	);
}
