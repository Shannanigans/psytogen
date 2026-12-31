import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { type Answered, inner, readOf } from "../reading.js";
import type {
	EvalEntry,
	EvalsRead,
	InstanceHistoryRead,
	InstanceRow,
} from "../reads.js";
import { AskDialog, lineFrom } from "./act-dialog.js";
import { actAddress, queryOf, type Where } from "./addresses.js";
import { sizeWords } from "./evals.js";
import { useScreenDialog } from "./frame.js";
import { useRead } from "./served.js";
import { counted } from "./words.js";

type Asking = {
	readonly row: InstanceRow;
	readonly at: number;
	readonly refused?: string;
};

export const wordsLine = (words: InstanceHistoryRead["words"]): string =>
	words.length === 0
		? "none: no message or answer of a person is among its facts"
		: words
				.map((w) =>
					[
						w.messages > 0 ? counted(w.messages, "message") : "",
						w.answers > 0 ? counted(w.answers, "answer") : "",
					]
						.filter((part) => part !== "")
						.join(" and ")
						.concat(` of ${w.party}`),
				)
				.join("; ");

export const outcomeBroken = (
	words: string,
	rule: EvalsRead["outcome"],
): string | undefined =>
	new TextEncoder().encode(words).length > rule.most ||
	new RegExp(rule.refused, "u").test(words)
		? rule.rule
		: undefined;

export function CaseAsking({
	row,
	evals,
	at,
	copied,
	unread,
	rule,
	name,
	setName,
	outcome,
	setOutcome,
	outcomeBreaks,
	refused,
	choose,
}: {
	row: InstanceRow;
	evals: readonly EvalEntry[];
	at: number;
	copied: InstanceHistoryRead | null | undefined;
	unread: string | undefined;
	rule: EvalsRead["caseName"];
	name: string;
	setName: (name: string) => void;
	outcome: string;
	setOutcome: (outcome: string) => void;
	outcomeBreaks: string | undefined;
	refused: string | undefined;
	choose: (by: number) => void;
}) {
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.focus(), []);
	const e = evals[at];
	if (e === undefined) return null;
	const names = e.cases.map((c) => c.name);
	const taken = names.includes(name);
	const broken = name !== "" && !new RegExp(rule.pattern).test(name);
	const shown = name === "" ? "<name>" : name;
	const file = `${e.directory}/cases/${shown}.history.json`;
	const head = copied?.head ?? row.head;
	const rows: [string, ReactNode][] = [
		[
			"instance",
			<span key="instance">
				<span className="v">{row.id}</span> · {row.state} · head {head}
			</span>,
		],
		[
			"eval",
			<span key="eval">
				<span className="v">{e.name}</span>{" "}
				<span className="lowv">
					·{" "}
					{evals.length === 1 ? (
						`the one eval of ${row.flow}`
					) : (
						<>
							{at + 1} of {evals.length} evals of {row.flow}: <kbd>↑</kbd>
							<kbd>↓</kbd> another
						</>
					)}
				</span>
			</span>,
		],
		["it joins", names.join(", ") || "no case yet"],
		[
			"copies",
			unread !== undefined ? (
				<span key="copies" className="r">
					{unread}
				</span>
			) : copied === undefined ? (
				"reading its history…"
			) : copied === null ? (
				"no history: no flow was started at this id"
			) : (
				<span key="copies">
					{counted(copied.facts, "fact")} of its own, up to its head, seq{" "}
					{copied.head}
					{copied.entities === 0
						? "; its steps read no other entity"
						: `, and ${copied.entities} ${copied.entities === 1 ? "entity" : "entities"} its steps name`}{" "}
					· <span className="v">{sizeWords(copied.bytes)}</span>
					<br />
					<span className="lowv">
						what it records after seq {copied.head} is not in the case
					</span>
				</span>
			),
		],
		[
			"into",
			<span key="into">
				<span className="v">{file}</span>
				<br />
				<span className="lowv">in the working tree; nothing is committed</span>
				{outcome.trim() !== "" && (
					<>
						<br />
						<span className="v">{`${e.directory}/cases/${shown}.outcome.md`}</span>
					</>
				)}
			</span>,
		],
	];
	return (
		<>
			<p className="act-warn">
				The file is meant to be committed with the eval, and it holds the
				person's words:{" "}
				{copied === undefined || copied === null
					? "counted once its history is read"
					: wordsLine(copied.words)}
				. Read it before you commit it.
			</p>
			<div className="kv-grid">
				{rows.map(([label, value]) => (
					<Fragment key={label}>
						<span className="label">{label}</span>
						<span>{value}</span>
					</Fragment>
				))}
			</div>
			<label className="case-field">
				<span className="prompt">›</span>
				<input
					ref={field}
					value={name}
					placeholder="the case's name"
					aria-label="the case's name"
					spellCheck={false}
					disabled={refused !== undefined}
					onChange={(ev) => setName(ev.target.value)}
					onKeyDown={(ev) => {
						if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
						ev.preventDefault();
						choose(ev.key === "ArrowDown" ? 1 : -1);
					}}
				/>
				<span className={broken || taken ? "hint r" : "hint"}>
					{taken ? `${e.name} holds a case ${name} already` : rule.rule}
				</span>
			</label>
			<label className="case-field">
				<span className="prompt">›</span>
				<span className="opt">optional</span>
				<textarea
					value={outcome}
					placeholder="the outcome the case wants, in plain words"
					aria-label="the outcome the case wants"
					spellCheck={false}
					disabled={refused !== undefined}
					onChange={(ev) => setOutcome(ev.target.value)}
				/>
				{outcomeBreaks !== undefined && (
					<span className="hint r">{outcomeBreaks}</span>
				)}
				<span className="hint">
					Written beside the history as{" "}
					<span className="v">{shown}.outcome.md</span>. The judge rates every
					run of this case against it, an informed person is told it, and it
					alone rules the case's verdicts. Left empty, no file is written: the
					case is ruled by the eval's rule.
				</span>
			</label>
			<p className="act-cmd">
				runs{" "}
				<span className="v">
					psytogen history '{row.id}' --out {file}
				</span>
			</p>
			<p className="case-keys">
				<kbd>tab</kbd> the outcome <kbd>⌘⏎</kbd> add, from the outcome
			</p>
		</>
	);
}

export function useCaseAsking({
	where,
	tick,
	say,
	again,
}: {
	where: Where;
	tick: number;
	say: (line: string) => void;
	again: () => void;
}): {
	readonly ask: (row: InstanceRow | undefined) => void;
	readonly open: boolean;
	readonly drawn: ReactNode;
	readonly keys: { "act-confirm": () => void; "act-cancel": () => void };
} {
	const [asking, setAsking] = useState<Asking | undefined>(undefined);
	const [name, setName] = useState("");
	const [outcome, setOutcome] = useState("");
	const [busy, setBusy] = useState(false);
	const read = readOf(useRead<EvalsRead>(where, tick, ["evals"]));
	const history = inner(
		useRead<Answered<InstanceHistoryRead | null>>(
			where,
			0,
			asking === undefined ? undefined : ["history"],
			queryOf({ id: asking?.row.id }),
		),
	);
	const copied = readOf(history);
	useScreenDialog("act", asking !== undefined);
	const evals = (read?.evals ?? []).filter((e) => e.flow === asking?.row.flow);
	const e = asking === undefined ? undefined : evals[asking.at];
	const words = outcome.trim();
	const breaks =
		read === undefined ? undefined : outcomeBroken(words, read.outcome);
	const valid =
		read !== undefined &&
		e !== undefined &&
		new RegExp(read.caseName.pattern).test(name) &&
		!e.cases.some((c) => c.name === name) &&
		breaks === undefined;
	const ask = (row: InstanceRow | undefined) => {
		if (row === undefined || asking !== undefined) return;
		if (!row.acts.includes("case")) {
			say(`${row.flow} has no eval: psytogen add eval ${row.flow} writes one`);
			return;
		}
		setName("");
		setOutcome("");
		setAsking({ row, at: 0 });
	};
	const close = () => {
		setAsking(undefined);
	};
	const cancel = () => {
		if (busy) return;
		const was = asking;
		close();
		if (was?.refused !== undefined) again();
	};
	const confirm = () => {
		if (
			asking === undefined ||
			busy ||
			asking.refused !== undefined ||
			!valid ||
			e === undefined ||
			copied === undefined ||
			copied === null
		)
			return;
		setBusy(true);
		fetch(actAddress(where, "case"), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				eval: e.name,
				id: asking.row.id,
				name,
				head: String(copied.head),
				...(words === "" ? {} : { outcome: words }),
			}),
		})
			.then(async (answer) => {
				const line = await lineFrom(answer, "case");
				if (answer.ok) {
					say(`${line} · g e Evals`);
					close();
					again();
				} else setAsking({ ...asking, refused: line });
			})
			.catch((error: unknown) =>
				setAsking({ ...asking, refused: `the case failed: ${String(error)}` }),
			)
			.finally(() => setBusy(false));
	};
	return {
		ask,
		open: asking !== undefined,
		drawn:
			asking === undefined || read === undefined ? null : (
				<AskDialog
					label="Add this instance as a case"
					title="Add this instance as a case"
					meta="writes the working tree"
					kind="make-case"
					busy={busy}
					busyWords="adding…"
					go="Add the case"
					ready={valid && copied !== undefined && copied !== null}
					refused={asking.refused}
					confirm={confirm}
					cancel={cancel}
				>
					<CaseAsking
						row={asking.row}
						evals={evals}
						at={asking.at}
						copied={copied}
						unread={history.state === "failed" ? history.line : undefined}
						rule={read.caseName}
						name={name}
						setName={setName}
						outcome={outcome}
						setOutcome={setOutcome}
						outcomeBreaks={breaks}
						refused={asking.refused}
						choose={(by) =>
							setAsking({
								...asking,
								at: (asking.at + by + evals.length) % evals.length,
							})
						}
					/>
				</AskDialog>
			),
		keys: { "act-confirm": confirm, "act-cancel": cancel },
	};
}
