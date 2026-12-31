import { Fragment, type ReactNode, useState } from "react";
import type { Cell, EvalEntry, EvalRunRead } from "../reads.js";
import { AskDialog, lineFrom } from "./act-dialog.js";
import { actAddress, type Where } from "./addresses.js";
import {
	askedNoModel,
	committedFor,
	differWords,
	type Shown,
	spentWords,
} from "./evals.js";
import { useScreenDialog } from "./frame.js";

type Asking =
	| {
			readonly act: "run";
			readonly e: EvalEntry;
			readonly c: Cell;
			readonly history: string;
	  }
	| {
			readonly act: "accept";
			readonly e: EvalEntry;
			readonly run: EvalRunRead & { readonly result: Shown };
			readonly refused?: string;
	  }
	| {
			readonly act: "stop";
			readonly e: EvalEntry;
			readonly c: Cell;
			readonly refused?: string;
	  };

export type EvalAsked =
	| {
			readonly state: "asked";
			readonly line: string;
			readonly e: EvalEntry;
			readonly c: Cell;
	  }
	| { readonly state: "answered"; readonly ok: boolean; readonly line: string };

export const askedTone = (asked: EvalAsked): "running" | "ok" | "refused" =>
	asked.state === "asked" ? "running" : asked.ok ? "ok" : "refused";

function Rows({ rows }: { rows: readonly [string, ReactNode][] }) {
	return (
		<div className="kv-grid">
			{rows.map(([label, value]) => (
				<Fragment key={label}>
					<span className="label">{label}</span>
					<span>{value}</span>
				</Fragment>
			))}
		</div>
	);
}

export function RunAsking({ e, c, history }: Extract<Asking, { act: "run" }>) {
	const committed = committedFor(e, c);
	return (
		<>
			<p className="act-warn">
				A run replays the history forward as <b>psytogen eval</b> does: where
				the flow, its person or its judge asks a model, it spends that model's
				credits.{" "}
				{committed === undefined
					? "Nothing is committed for this cell to say what it spent."
					: askedNoModel(committed)
						? "The committed run of this cell asked no model."
						: `The committed run of this cell spent ${spentWords(committed)}.`}
			</p>
			<Rows
				rows={[
					[
						"eval",
						<span className="v" key="eval">
							{e.name}
						</span>,
					],
					["case", c.case],
					["point", c.point],
					["change", c.change],
					["history", history],
					["writes", "a run file under .psytogen/evals/; nothing committed"],
				]}
			/>
			<p className="act-cmd">
				runs{" "}
				<span className="v">
					psytogen eval {e.name}/{c.case}:{c.point} --change {c.change}
				</span>
			</p>
		</>
	);
}

function AcceptAsking({ e, run }: Extract<Asking, { act: "accept" }>) {
	const was = committedFor(e, run);
	const now = run.result;
	const file =
		typeof e.committed === "object" && e.committed !== null
			? e.committed.file
			: e.resultFile;
	return (
		<>
			<p className="act-warn">
				{was === undefined
					? `Nothing is committed for ${run.case}:${run.point} under ${run.change}: this run's entry is added.`
					: was.verdict === now.verdict && was.score === now.score
						? `It replaces the committed entry for ${run.case}:${run.point} under ${run.change}: the verdict stays ${now.verdict}, score ${now.score}; the entry's facts and run are this run's.`
						: `It replaces the committed entry for ${run.case}:${run.point} under ${run.change}: ${was.verdict} score ${was.score} becomes ${now.verdict} score ${now.score}.`}{" "}
				The file <b>{file}</b> changes; commit it as code.
			</p>
			<Rows
				rows={[
					["run", run.file],
					["case", `${run.case} · ${run.point} · ${run.change}`],
					[
						"verdict",
						`${now.verdict}${now.by === "outcome" ? " · by outcome" : ""} · score ${now.score}`,
					],
					[
						"differs",
						`${differWords(now.differing.length)}${now.by === "outcome" ? ", not counted" : ""}`,
					],
				]}
			/>
			<p className="act-cmd">
				runs{" "}
				<span className="v">
					psytogen eval {e.name} --accept-run {run.file}
				</span>
			</p>
		</>
	);
}

export function StopAsking({ e, c }: Extract<Asking, { act: "stop" }>) {
	return (
		<>
			<p className="act-warn">
				It sends SIGINT to the Vitest this page started for the run, as Ctrl-C
				sends it to <b>psytogen eval</b>, and waits for it to close, SIGKILL
				after 10 s. Nothing is committed; a run file it wrote stays whole, read
				interrupted where its cell had not ended.
			</p>
			<Rows
				rows={[
					[
						"eval",
						<span className="v" key="eval">
							{e.name}
						</span>,
					],
					["case", c.case],
					["point", c.point],
					["change", c.change],
				]}
			/>
			<p className="act-cmd">
				as Ctrl-C on{" "}
				<span className="v">
					psytogen eval {e.name}/{c.case}:{c.point} --change {c.change}
				</span>
			</p>
		</>
	);
}

export function useEvalActs({ where }: { where: Where }): {
	readonly askRun: (e: EvalEntry, c: Cell, history: string) => void;
	readonly askAccept: (
		e: EvalEntry,
		run: EvalRunRead | undefined,
		listed: boolean,
	) => void;
	readonly askStop: () => void;
	readonly asked: EvalAsked | undefined;
	readonly untaken: string | undefined;
	readonly notTaken: (line: string) => void;
	readonly going: boolean;
	readonly drawn: ReactNode;
	readonly keys: { "act-confirm": () => void; "act-cancel": () => void };
} {
	const [asking, setAsking] = useState<Asking | undefined>(undefined);
	const [asked, setAsked] = useState<EvalAsked | undefined>(undefined);
	const [untaken, setUntaken] = useState<string | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	useScreenDialog("act", asking !== undefined);
	const open = (next: Asking) => {
		if (asking !== undefined) return;
		setUntaken(undefined);
		setAsking(next);
	};
	const close = () => {
		setAsking(undefined);
	};
	const askRun = (e: EvalEntry, c: Cell, history: string) => {
		if (asked?.state === "asked") {
			setUntaken(`${asked.line} ask again once it answers`);
			return;
		}
		open({ act: "run", e, c, history });
	};
	const askAccept = (
		e: EvalEntry,
		run: EvalRunRead | undefined,
		listed: boolean,
	) => {
		if (run?.result !== undefined) {
			open({ act: "accept", e, run: { ...run, result: run.result } });
			return;
		}
		setUntaken(
			run !== undefined
				? `nothing accepted: ${run.file} is ${run.state}; only a finished run is accepted`
				: listed
					? `nothing accepted: ${e.name}'s committed result is chosen, not a run; → chooses a run, then A accepts it`
					: `nothing accepted: ${e.name} has no run here to accept; R runs a cell, then → chooses its run and A accepts it`,
		);
	};
	const askStop = () => {
		if (asked?.state !== "asked") {
			setUntaken("no run started from this page is going");
			return;
		}
		open({ act: "stop", e: asked.e, c: asked.c });
	};
	const post = (act: string, body: Record<string, string>) =>
		fetch(actAddress(where, act), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	const confirm = () => {
		if (asking === undefined || busy) return;
		if (asking.act === "run") {
			const { e, c } = asking;
			close();
			setAsked({
				state: "asked",
				line: `running ${e.name}/${c.case}:${c.point} under ${c.change}…`,
				e,
				c,
			});
			post("run", {
				eval: e.name,
				case: c.case,
				point: c.point,
				change: c.change,
			})
				.then(async (answer) =>
					setAsked({
						state: "answered",
						ok: answer.ok,
						line: await lineFrom(answer, "run"),
					}),
				)
				.catch((error: unknown) =>
					setAsked({
						state: "answered",
						ok: false,
						line: `the run failed: ${String(error)}`,
					}),
				);
			return;
		}
		if (asking.refused !== undefined) return;
		if (asking.act === "stop") {
			setBusy(true);
			post("stop", { eval: asking.e.name })
				.then(async (answer) => {
					const line = await lineFrom(answer, "stop");
					if (answer.ok) {
						setAsked((now) =>
							now?.state === "asked" ? { ...now, line: `${line}…` } : now,
						);
						close();
					} else setAsking({ ...asking, refused: line });
				})
				.catch((error: unknown) =>
					setAsking({
						...asking,
						refused: `the stop failed: ${String(error)}`,
					}),
				)
				.finally(() => setBusy(false));
			return;
		}
		const { e, run } = asking;
		setBusy(true);
		post("accept", {
			eval: e.name,
			run: run.file,
			runSeen: run.seen,
			resultSeen: e.resultSeen,
		})
			.then(async (answer) => {
				const line = await lineFrom(answer, "accept");
				if (answer.ok) {
					setAsked({ state: "answered", ok: true, line });
					close();
				} else setAsking({ ...asking, refused: line });
			})
			.catch((error: unknown) =>
				setAsking({
					...asking,
					refused: `the accept failed: ${String(error)}`,
				}),
			)
			.finally(() => setBusy(false));
	};
	const cancel = () => {
		if (!busy) close();
	};
	return {
		askRun,
		askAccept,
		askStop,
		asked,
		untaken,
		notTaken: setUntaken,
		going: asked?.state === "asked",
		drawn:
			asking === undefined ? null : (
				<AskDialog
					label={
						asking.act === "run"
							? `Run ${asking.e.name}`
							: asking.act === "stop"
								? `Stop the run of ${asking.e.name}`
								: `Accept ${asking.run.file}`
					}
					title={
						asking.act === "run"
							? "Run this cell"
							: asking.act === "stop"
								? "Stop this run"
								: "Accept this run as the committed result"
					}
					meta={asking.e.name}
					busy={busy}
					busyWords={asking.act === "stop" ? "stopping…" : "accepting…"}
					go={
						asking.act === "run"
							? "Run it"
							: asking.act === "stop"
								? "Stop it"
								: "Accept it"
					}
					ready
					refused={asking.act === "run" ? undefined : asking.refused}
					confirm={confirm}
					cancel={cancel}
				>
					{asking.act === "run" ? (
						<RunAsking {...asking} />
					) : asking.act === "stop" ? (
						<StopAsking {...asking} />
					) : (
						<AcceptAsking {...asking} />
					)}
				</AskDialog>
			),
		keys: { "act-confirm": confirm, "act-cancel": cancel },
	};
}
