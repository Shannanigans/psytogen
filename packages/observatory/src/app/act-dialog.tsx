import { type ReactNode, useEffect, useRef, useState } from "react";
import { readOf } from "../reading.js";
import type { DatabaseRead, InstanceRow, OffersRead } from "../reads.js";
import { actAddress, type Where } from "./addresses.js";
import { useScreenDialog } from "./frame.js";
import { stateWords } from "./instances.js";
import { useRead } from "./served.js";
import { place } from "./worktrees.js";

export type ActName = "end" | "resume";

type Asking = {
	readonly act: ActName;
	readonly row: InstanceRow;
	readonly refused?: string;
};

const ACTED: Readonly<Record<ActName, string>> = {
	end: "End",
	resume: "Resume",
};

function Writes({
	act,
	row,
	database,
}: {
	act: ActName;
	row: InstanceRow;
	database: ReactNode;
}) {
	if (act === "end") {
		return (
			<p>
				Writes its end, <b>flow_failed</b> with the reason below, on its journal
				in the database {database}, for good: its parent is told and nothing
				runs it again.
			</p>
		);
	}
	return (
		<p>
			Writes one <b>retry</b> on its inbox in the database {database}. The
			worker then runs {row.stepAt === undefined ? "it" : row.stepAt} again.
		</p>
	);
}

export function AskDialog({
	label,
	title,
	meta,
	kind,
	busy,
	busyWords,
	go,
	ready,
	refused,
	confirm,
	cancel,
	children,
}: {
	label: string;
	title: ReactNode;
	meta: ReactNode;
	kind?: string;
	busy: boolean;
	busyWords: string;
	go: string;
	ready: boolean;
	refused: string | undefined;
	confirm: () => void;
	cancel: () => void;
	children: ReactNode;
}) {
	return (
		<div className="scrim act-scrim">
			<form
				className={kind === undefined ? "canopy act" : `canopy act ${kind}`}
				role="dialog"
				aria-label={label}
				onSubmit={(e) => {
					e.preventDefault();
					confirm();
				}}
				onKeyDown={(e) => {
					if (e.key === "Escape") {
						e.preventDefault();
						cancel();
					} else if (
						e.key === "Enter" &&
						(e.target instanceof HTMLInputElement ||
							(e.target instanceof HTMLTextAreaElement &&
								(e.metaKey || e.ctrlKey)))
					) {
						e.preventDefault();
						confirm();
					}
				}}
			>
				<div className="pane-head">
					<span className="title">{title}</span>
					<span className="meta">{meta}</span>
				</div>
				{children}
				{refused !== undefined && (
					<p className="act-refused" role="alert">
						refused: {refused}
					</p>
				)}
				<div className="act-buttons">
					<button type="button" onClick={cancel} disabled={busy}>
						{refused === undefined ? "Cancel" : "Close"} <kbd>esc</kbd>
					</button>
					<button
						type="submit"
						className="go"
						disabled={busy || refused !== undefined || !ready}
					>
						{busy ? busyWords : go} <kbd>enter</kbd>
					</button>
				</div>
			</form>
		</div>
	);
}

export function ActDialog({
	asking,
	database,
	by,
	busy,
	reason,
	setReason,
	confirm,
	cancel,
}: {
	asking: Asking;
	database: DatabaseRead | undefined;
	by: string | null;
	busy: boolean;
	reason: string;
	setReason: (reason: string) => void;
	confirm: () => void;
	cancel: () => void;
}) {
	const { act, row, refused } = asking;
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.focus(), []);
	const at =
		database !== undefined && "at" in database ? database.at : undefined;
	const named =
		at === undefined || at === null ? (
			<b>psytogen view reads, not named</b>
		) : (
			<b className="act-database">{place(at)}</b>
		);
	const shell =
		act === "end"
			? `psytogen end ${row.id} --reason …`
			: `psytogen resume ${row.id}`;
	return (
		<AskDialog
			label={`${ACTED[act]} ${row.id}`}
			title={`${ACTED[act]} ${row.id}?`}
			meta={row.flow}
			busy={busy}
			busyWords="acting…"
			go={ACTED[act]}
			ready={act !== "end" || reason.trim() !== ""}
			refused={refused}
			confirm={confirm}
			cancel={cancel}
		>
			<p className={`act-state st-${row.state}`}>{stateWords(row)}</p>
			<Writes act={act} row={row} database={named} />
			<p className="dim">
				Recorded {act === "end" ? "by" : "from"}:{" "}
				{by === null
					? "nobody (psytogen view --by user:<id> names who)"
					: `${by} (psytogen view --by)`}{" "}
				· the same as {shell} from the shell.
			</p>
			{act === "end" && (
				<label className="act-reason">
					<span className="label">why, required</span>
					<input
						ref={field}
						value={reason}
						maxLength={1000}
						disabled={refused !== undefined}
						onChange={(e) => setReason(e.target.value)}
					/>
				</label>
			)}
		</AskDialog>
	);
}

export const lineFrom = async (
	answer: Response,
	act: string,
): Promise<string> => {
	const told: unknown = await answer.json().catch(() => undefined);
	return typeof told === "object" && told !== null && "line" in told
		? String(told.line)
		: `the ${act} answered ${answer.status}`;
};

export function useAsking({
	where,
	database,
	say,
	again,
}: {
	where: Where;
	database: DatabaseRead | undefined;
	say: (line: string) => void;
	again: () => void;
}): {
	readonly ask: (act: ActName, row: InstanceRow | undefined) => void;
	readonly drawn: ReactNode;
	readonly keys: { "act-confirm": () => void; "act-cancel": () => void };
} {
	const offers = readOf(useRead<OffersRead>(where, 0, ["offers"]));
	const [asking, setAsking] = useState<Asking | undefined>(undefined);
	const [reason, setReason] = useState("");
	const [busy, setBusy] = useState(false);
	useScreenDialog("act", asking !== undefined);
	const ask = (act: ActName, row: InstanceRow | undefined) => {
		if (row === undefined || asking !== undefined) return;
		if (!row.acts.includes(act)) {
			say(
				act === "end"
					? `${row.id} offers no end: it is over already (${row.state})`
					: row.state === "held"
						? `${row.id} offers no resume: ${row.flow}'s code lists no retry`
						: `${row.id} offers no resume: it is ${row.state}, not held`,
			);
			return;
		}
		setReason("");
		setAsking({ act, row });
	};
	const cancel = () => {
		if (busy) return;
		const was = asking;
		setAsking(undefined);
		if (was?.refused !== undefined) again();
	};
	const confirm = () => {
		if (asking === undefined || busy || asking.refused !== undefined) return;
		const { act, row } = asking;
		if (act === "end" && reason.trim() === "") return;
		setBusy(true);
		const seen = { id: row.id, state: row.state, head: String(row.head) };
		fetch(actAddress(where, act), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(act === "end" ? { ...seen, reason } : seen),
		})
			.then(async (answer) => {
				const line = await lineFrom(answer, act);
				if (answer.ok) {
					say(line);
					setAsking(undefined);
					again();
				} else {
					setAsking({ act, row, refused: line });
				}
			})
			.catch((error: unknown) =>
				setAsking({ act, row, refused: `the ${act} failed: ${String(error)}` }),
			)
			.finally(() => setBusy(false));
	};
	return {
		ask,
		drawn:
			asking === undefined ? null : (
				<ActDialog
					asking={asking}
					database={database}
					by={offers?.by ?? null}
					busy={busy}
					reason={reason}
					setReason={setReason}
					confirm={confirm}
					cancel={cancel}
				/>
			),
		keys: { "act-confirm": confirm, "act-cancel": cancel },
	};
}
