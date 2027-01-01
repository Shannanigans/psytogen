import {
	type KeyboardEvent,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { useFold } from "../Fold.tsx";
import { Glide } from "../Glide.tsx";
import { type Bound, usePageKeys } from "../keys/bound.ts";
import {
	commandsOf,
	countUnder,
	type Entry,
	entriesOf,
	FILES,
	marksOf,
	openAbove,
	openFor,
	PROJECT,
	saysOf,
} from "./files.ts";
import {
	anchorOf,
	COMMANDS,
	type Command,
	commandAt,
	GROUPS,
} from "./groups.ts";
import { FIRST, Manual } from "./Manual.tsx";

/** The server lays nothing out: there the effect has nothing to do. */
const useLaidOut =
	typeof document === "undefined" ? useEffect : useLayoutEffect;

function bringIntoView(pane: HTMLElement, row: HTMLElement | null) {
	if (row === null) return;
	const top = row.offsetTop;
	const bottom = top + row.offsetHeight;
	if (top < pane.scrollTop + 34) pane.scrollTop = top - 34;
	else if (bottom > pane.scrollTop + pane.clientHeight - 6)
		pane.scrollTop = bottom - pane.clientHeight + 6;
}

function Commands({
	pane,
	command,
	path,
	pick,
	open,
	turn,
}: {
	pane: RefObject<HTMLDivElement | null>;
	command: Command;
	path: string | undefined;
	pick: (command: Command) => void;
	open: boolean;
	turn: (open: boolean) => void;
}) {
	const { shut, fold } = useFold(open, turn);
	const touched = useMemo(
		() => (path === undefined ? undefined : commandsOf(path)),
		[path],
	);
	useLaidOut(() => {
		const host = pane.current;
		if (host)
			bringIntoView(
				host,
				host.querySelector(touched === undefined ? ".sel" : ".w"),
			);
	}, [command, touched, pane, open]);
	return (
		<section className="pane p-cmd" aria-labelledby="commands">
			<div className="ph">
				<h2 id="commands">Commands</h2>
				<span>{COMMANDS.length}</span>
			</div>
			{fold(command, `All ${COMMANDS.length} commands`)}
			<div
				className="scroll cmds"
				role="listbox"
				aria-labelledby="commands"
				aria-activedescendant={`command-${anchorOf(command)}`}
				tabIndex={0}
				ref={pane}
				onClick={(event) => {
					const row = (event.target as Element).closest("[data-command]");
					const chosen = commandAt(row?.getAttribute("data-command") ?? "");
					if (chosen === undefined) return;
					pick(chosen);
					shut();
				}}
				onKeyDown={(event) => {
					const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
					if (step === undefined) return;
					event.preventDefault();
					const at =
						COMMANDS.indexOf(command) + (path === undefined ? step : 0);
					const next = COMMANDS[at];
					if (next !== undefined) pick(next);
				}}
			>
				<Glide over=".row" />
				{GROUPS.map(({ name, commands }) => (
					<div key={name} role="presentation">
						<p className="gh label" role="presentation">
							{name}
						</p>
						{commands.map((each) => {
							const selected = touched === undefined && each === command;
							const touch = touched?.get(each);
							const lit =
								touch === undefined ? "" : touch.written > 0 ? " w" : " rd";
							return (
								// biome-ignore lint/a11y/useFocusableInteractive: the list holds the focus and names the option
								<div
									key={each}
									id={`command-${anchorOf(each)}`}
									data-command={anchorOf(each)}
									className={`row${selected ? " sel" : lit}`}
									role="option"
									aria-selected={selected}
								>
									<span className="nm">{each}</span>
									<span className="mk">
										{touch === undefined
											? ""
											: touch.written === 0
												? "·"
												: `${touch.insertsAlone ? "~" : "+"}${touch.written > 1 ? touch.written : ""}`}
									</span>
								</div>
							);
						})}
					</div>
				))}
			</div>
		</section>
	);
}

function Foot({
	command,
	path,
}: {
	command: Command;
	path: string | undefined;
}) {
	if (path === undefined)
		return (
			<p>
				<b>{command}</b> {saysOf(command)}
			</p>
		);
	const writers = [...commandsOf(path)]
		.filter(([, { written }]) => written > 0)
		.map(([name]) => name);
	return (
		<p>
			<b>{path}</b> written by{" "}
			{writers.length === 0 ? "no psytogen command" : writers.join(", ")}
		</p>
	);
}

function Files({
	pane,
	command,
	path,
	pick,
	unfolded,
	unfold,
}: {
	pane: RefObject<HTMLDivElement | null>;
	command: Command;
	path: string | undefined;
	pick: (path: string) => void;
	unfolded: boolean;
	unfold: (unfolded: boolean) => void;
}) {
	const { fold } = useFold(unfolded, unfold);
	const [open, setOpen] = useState(() => openFor(command));
	const entries = useMemo(() => entriesOf(open), [open]);
	const marks = useMemo(
		() => (path === undefined ? marksOf(command) : new Map()),
		[command, path],
	);
	const writes = [...marks.values()].some((mark) => mark !== "·");
	useLaidOut(() => {
		const opened = openFor(command);
		setOpen(opened);
		const host = pane.current;
		const lit = marksOf(command);
		if (!host) return;
		const rows = entriesOf(opened);
		const at = rows.findIndex((entry) => lit.has(entry.path));
		const above = rows[at]?.path.replace(/\/?[^/]*$/, "");
		const row = host.querySelector<HTMLElement>(".row")?.offsetHeight ?? 0;
		const most = (at + 5) * row - host.clientHeight;
		host.scrollTop =
			most > 0
				? Math.max(most, rows.findIndex(({ path }) => path === above) * row)
				: 0;
	}, [command, pane]);
	useLaidOut(() => {
		if (path !== undefined) setOpen((now) => openAbove(path, now));
	}, [path]);
	const at = entries.findIndex((entry) => entry.path === path);
	const shown = at >= 0;
	useLaidOut(() => {
		if (path !== undefined && shown && pane.current)
			bringIntoView(pane.current, pane.current.querySelector(".sel"));
	}, [path, shown, pane]);
	useLaidOut(() => {
		if (unfolded && pane.current)
			bringIntoView(
				pane.current,
				pane.current.querySelector(".sel, .w:not(.dir)"),
			);
	}, [unfolded, pane]);

	const turn = (entry: Entry, to = !open.has(entry.path)) =>
		setOpen((now) => {
			const next = new Set(now);
			if (to) next.add(entry.path);
			else next.delete(entry.path);
			return next;
		});

	function walk(event: KeyboardEvent) {
		const here = entries[at];
		const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		if (move !== undefined) {
			const next = at < 0 ? 0 : Math.min(entries.length - 1, at + move);
			pick(entries[Math.max(0, next)]?.path ?? "");
		} else if (here === undefined) return;
		else if (event.key === "ArrowRight" && here.directory) {
			if (!open.has(here.path)) turn(here, true);
			else pick(entries[at + 1]?.path ?? here.path);
		} else if (event.key === "ArrowLeft") {
			if (here.directory && open.has(here.path)) turn(here, false);
			else if (here.path.includes("/"))
				pick(here.path.slice(0, here.path.lastIndexOf("/")));
		} else if (event.key === "Enter" && here.directory) turn(here);
		else return;
		event.preventDefault();
	}

	return (
		<section className="pane p-tree" aria-labelledby="files">
			<div className="ph">
				<h2 id="files">{PROJECT}/</h2>
				<span>{FILES.length} files</span>
			</div>
			{fold(`${PROJECT}/`, `${FILES.length} files`)}
			<div
				className={marks.size > 0 ? "scroll tree on" : "scroll tree"}
				role="tree"
				aria-labelledby="files"
				aria-activedescendant={at < 0 ? undefined : `file-${at}`}
				tabIndex={0}
				ref={pane}
				onKeyDown={walk}
				onClick={(event) => {
					const target = event.target as Element;
					const row = target.closest("[data-entry]");
					const entry = entries[Number(row?.getAttribute("data-entry") ?? -1)];
					if (entry === undefined) return;
					if (entry.directory)
						turn(
							entry,
							path === entry.path || target.tagName === "I"
								? !open.has(entry.path)
								: true,
						);
					pick(entry.path);
				}}
			>
				<Glide over=".row" />
				{entries.map((entry, i) => {
					const count = entry.directory ? countUnder(marks, entry.path) : 0;
					const mark = entry.directory
						? count > 0
							? String(count)
							: ""
						: (marks.get(entry.path) ?? "");
					const lit =
						mark === ""
							? ""
							: (entry.directory ? writes : mark !== "·")
								? " w"
								: " rd";
					const selected = entry.path === path;
					const opened = open.has(entry.path);
					return (
						// biome-ignore lint/a11y/useFocusableInteractive: the tree holds the focus and names the item
						<div
							key={entry.path}
							id={`file-${i}`}
							data-entry={i}
							className={`row${entry.directory ? " dir" : ""}${selected ? " sel" : lit}`}
							role="treeitem"
							aria-level={entry.depth + 1}
							aria-expanded={entry.directory ? opened : undefined}
							aria-selected={selected}
							style={{ "--d": entry.depth } as object}
						>
							<i aria-hidden="true">
								{entry.directory ? (opened ? "▾" : "▸") : ""}
							</i>
							<span className="nm">
								{entry.name}
								{entry.directory ? "/" : ""}
							</span>
							<span className="mk">{mark}</span>
						</div>
					);
				})}
			</div>
			<div className="foot">
				<Foot command={command} path={path} />
				<p className="key">
					<span>
						<em>+</em> writes
					</span>
					<span>
						<em>~</em> inserts into
					</span>
					<span>· reads</span>
				</p>
			</div>
		</section>
	);
}

export function Explorer() {
	const { hash } = useLocation();
	const navigate = useNavigate();
	const [command, setCommand] = useState<Command>(FIRST);
	const [path, setPath] = useState<string>();
	const [unfolded, setUnfolded] = useState<"commands" | "files">();
	const commands = useRef<HTMLDivElement>(null);
	const files = useRef<HTMLDivElement>(null);
	const manual = useRef<HTMLDivElement>(null);

	const pick = useCallback(
		(chosen: Command) => {
			setPath(undefined);
			setCommand(chosen);
			navigate(`#${anchorOf(chosen)}`, {
				replace: true,
				preventScrollReset: true,
			});
		},
		[navigate],
	);
	useEffect(() => {
		const named = commandAt(hash.slice(1));
		if (named === undefined) return;
		setPath(undefined);
		setCommand(named);
	}, [hash]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another command's text begins at its top
	useEffect(() => {
		if (manual.current) manual.current.scrollTop = 0;
	}, [command]);

	usePageKeys(
		useMemo((): readonly Bound[] => {
			const next = (step: number) => {
				const chosen = COMMANDS[COMMANDS.indexOf(command) + step];
				if (chosen !== undefined) pick(chosen);
			};
			return [
				{ press: "j", help: "next command", run: () => next(1) },
				{ press: "k", help: "previous", run: () => next(-1) },
				{
					press: "c",
					help: "commands, then ↑ ↓",
					run: () => {
						flushSync(() => setUnfolded("commands"));
						commands.current?.focus();
					},
				},
				{
					press: "f",
					help: "files, then arrows",
					run: () => {
						flushSync(() => setUnfolded("files"));
						files.current?.focus();
					},
				},
				{
					press: "d",
					help: "documentation",
					run: () => manual.current?.focus(),
				},
			];
		}, [command, pick]),
		useMemo(
			() => ({
				placeholder: "Find a command or a file",
				rows: [
					...COMMANDS.map((each) => ({
						group: "Commands",
						kind: "command",
						label: each,
						hint: "",
						run: () => pick(each),
					})),
					...FILES.map((file) => ({
						group: "Files",
						kind: "file",
						label: file,
						hint: "",
						run: () => {
							flushSync(() => {
								setPath(file);
								setUnfolded("files");
							});
							files.current?.focus();
						},
					})),
				],
			}),
			[pick],
		),
	);

	return (
		<div className="docs">
			<Commands
				pane={commands}
				command={command}
				path={path}
				pick={pick}
				open={unfolded === "commands"}
				turn={(to) => setUnfolded(to ? "commands" : undefined)}
			/>
			<Files
				pane={files}
				command={command}
				path={path}
				pick={setPath}
				unfolded={unfolded === "files"}
				unfold={(to) => setUnfolded(to ? "files" : undefined)}
			/>
			<section className="pane p-doc" aria-labelledby="command">
				<div className="ph">
					<h2 id="command">{command}</h2>
					<span>psytogen {command} --help --all</span>
				</div>
				{/* biome-ignore lint/a11y/noNoninteractiveTabindex: a pane that scrolls is reached by the keys */}
				<div className="scroll" ref={manual} tabIndex={0}>
					<Manual command={command} />
				</div>
			</section>
		</div>
	);
}
