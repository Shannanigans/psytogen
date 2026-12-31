import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import type { EvalEntry, InstanceRow } from "../reads.js";
import { ActDialog } from "./act-dialog.js";
import { CaseAsking, outcomeBroken, wordsLine } from "./case-act.js";
import { RunAsking, StopAsking } from "./eval-acts.js";

const text = (html: string) =>
	html
		.replaceAll("<!-- -->", "")
		.replace(/<[^>]+>/g, " ")
		.replaceAll("&#x27;", "'")
		.replace(/\s+/g, " ")
		.trim();

const row = {
	id: "Order.fulfil:Order-1",
	flow: "Order.fulfil",
	state: "held",
	head: 7,
	holdReason: "failures",
	stepAt: "reserve",
	acts: ["end", "resume"],
} as unknown as InstanceRow;

const drawn = (
	act: "end" | "resume",
	more: { reason?: string; refused?: string; busy?: boolean } = {},
) =>
	renderToString(
		<ActDialog
			asking={{
				act,
				row,
				...(more.refused === undefined ? {} : { refused: more.refused }),
			}}
			database={{
				database: "answering",
				at: { host: "localhost", port: "5432", name: "orders" },
				live: true,
			}}
			by={null}
			busy={more.busy ?? false}
			reason={more.reason ?? ""}
			setReason={() => {}}
			confirm={() => {}}
			cancel={() => {}}
		/>,
	);

const go = (html: string) =>
	/<button type="submit" class="go"( disabled="")?/.exec(html)?.[1] ===
	undefined;

test("end and resume ask in the one dialog: the instance, its state, what is written where and by whom; an end's reason required before it acts, a refusal shown and acting no more", () => {
	const end = drawn("end");
	expect(end).toContain('role="dialog" aria-label="End Order.fulfil:Order-1"');
	expect(text(end)).toContain("End Order.fulfil:Order-1? Order.fulfil");
	expect(text(end)).toContain(
		"Writes its end, flow_failed with the reason below",
	);
	expect(text(end)).toContain(
		"the same as psytogen end Order.fulfil:Order-1 --reason … from the shell",
	);
	expect(text(end)).toContain("why, required");
	expect(end).toContain('class="act-state st-held"');
	expect([
		go(end),
		go(drawn("end", { reason: " " })),
		go(drawn("end", { reason: "stuck" })),
	]).toEqual([false, false, true]);
	const resume = drawn("resume");
	expect(text(resume)).toContain("Resume Order.fulfil:Order-1? Order.fulfil");
	expect(text(resume)).toContain(
		"Writes one retry on its inbox in the database",
	);
	expect(text(resume)).toContain("The worker then runs reserve again.");
	expect(text(resume)).not.toContain("why, required");
	expect(go(resume)).toBe(true);
	const refused = drawn("resume", { refused: "the row moved" });
	expect(text(refused)).toContain("refused: the row moved");
	expect(go(refused)).toBe(false);
	expect(text(drawn("end", { reason: "stuck", busy: true }))).toContain(
		"acting…",
	);
});

test("the run's dialog says what a run can spend, from what the committed run of the cell spent", () => {
	const e = (credits: number | null) =>
		({
			name: "Order.fulfil",
			committed:
				credits === null
					? null
					: {
							file: "backend/src/modules/Order/evals/fulfil/fulfil.json",
							results: [
								{
									case: "recorded",
									point: "after-start",
									change: "none",
									verdict: "pass",
									score: 1,
									spend: {
										recorded: { calls: 0, credits: 0 },
										replayed: { calls: credits === 0 ? 0 : 1, credits },
										person: { calls: 0, credits: 0 },
										judge: { calls: 0, credits: 0 },
									},
									differing: [],
								},
							],
						},
		}) as unknown as EvalEntry;
	const run = (credits: number | null) =>
		text(
			renderToString(
				<RunAsking
					act="run"
					e={e(credits)}
					c={{ case: "recorded", point: "after-start", change: "none" }}
					history="cases/recorded.history.json"
				/>,
			),
		);
	for (const credits of [null, 0, 0.25])
		expect(run(credits)).toContain(
			"where the flow, its person or its judge asks a model, it spends that model's credits.",
		);
	expect(run(null)).toContain(
		"Nothing is committed for this cell to say what it spent.",
	);
	expect(run(0)).toContain("The committed run of this cell asked no model.");
	expect(run(0.25)).toContain(
		"The committed run of this cell spent 0.2500 cr.",
	);
	expect(run(0)).toContain(
		"writes a run file under .psytogen/evals/; nothing committed runs psytogen eval Order.fulfil/recorded:after-start --change none",
	);
});

test("the stop's dialog names the run's cell and says what a stop sends and leaves", () => {
	const said = text(
		renderToString(
			<StopAsking
				act="stop"
				e={{ name: "Order.fulfil" } as unknown as EvalEntry}
				c={{ case: "recorded", point: "after-start", change: "none" }}
			/>,
		),
	);
	expect(said).toBe(
		"It sends SIGINT to the Vitest this page started for the run, as Ctrl-C sends it to psytogen eval , and waits for it to close, SIGKILL after 10 s. Nothing is committed; a run file it wrote stays whole, read interrupted where its cell had not ended. eval Order.fulfil case recorded point after-start change none as Ctrl-C on psytogen eval Order.fulfil/recorded:after-start --change none",
	);
});

test("the case's dialog says the person's words it holds, the eval it joins among its flow's, what it copies and where, the rule red where the name breaks it or is taken, the outcome's red where it breaks the server's rule, in bytes, and the command", () => {
	const entry = (name: string, cases: string[]) =>
		({
			name,
			flow: "Order.fulfil",
			directory: `backend/src/modules/Order/evals/${name.slice(6)}`,
			cases: cases.map((c) => ({ name: c })),
		}) as unknown as EvalEntry;
	const evals = [
		entry("Order.fulfil", ["late-pay", "recorded"]),
		entry("Order.refund", ["recorded"]),
	];
	const drawnCase = (
		name: string,
		outcome = "",
		unread?: string,
		outcomeBreaks?: string,
	) =>
		renderToString(
			<CaseAsking
				row={{ ...row, state: "waiting", acts: ["case"] }}
				evals={evals}
				at={0}
				copied={{
					id: row.id,
					head: 7,
					facts: 7,
					entities: 1,
					bytes: 2048,
					words: [{ party: "user:u-118", messages: 2, answers: 1 }],
				}}
				unread={unread}
				rule={{
					pattern: "^[a-z][a-z0-9-]{0,63}$",
					rule: "a-z, 0-9 and -, a letter first, at most 64",
				}}
				name={name}
				setName={() => {}}
				outcome={outcome}
				setOutcome={() => {}}
				outcomeBreaks={outcomeBreaks}
				refused={undefined}
				choose={() => {}}
			/>,
		);
	const fresh = text(drawnCase("dup-charge", "Paid once."));
	expect(fresh).toContain(
		"it holds the person's words: 2 messages and 1 answer of user:u-118. Read it before you commit it.",
	);
	expect(fresh).toContain(
		"Order.fulfil · 1 of 2 evals of Order.fulfil: ↑ ↓ another",
	);
	expect(fresh).toContain("it joins late-pay, recorded");
	expect(fresh).toContain(
		"7 facts of its own, up to its head, seq 7, and 1 entity its steps name · 2.0 KB",
	);
	expect(fresh).toContain(
		"backend/src/modules/Order/evals/fulfil/cases/dup-charge.history.json in the working tree; nothing is committed backend/src/modules/Order/evals/fulfil/cases/dup-charge.outcome.md",
	);
	expect(fresh).toContain(
		"runs psytogen history 'Order.fulfil:Order-1' --out backend/src/modules/Order/evals/fulfil/cases/dup-charge.history.json",
	);
	expect(drawnCase("dup-charge")).toContain('class="hint"');
	expect(drawnCase("Dup")).toContain('class="hint r"');
	expect(text(drawnCase("late-pay"))).toContain(
		"Order.fulfil holds a case late-pay already",
	);
	expect(
		text(
			drawnCase("long", "", "Order.fulfil:Order-1 holds more than 10000 facts"),
		),
	).toContain("copies Order.fulfil:Order-1 holds more than 10000 facts into");
	const rule = {
		most: 4096,
		refused: "(?![\\t\\n])\\p{Cc}",
		rule: "plain words",
	};
	expect(outcomeBroken("é".repeat(2048), rule)).toBeUndefined();
	expect(outcomeBroken("é".repeat(2049), rule)).toBe("plain words");
	expect(outcomeBroken("a\u0007", rule)).toBe("plain words");
	expect(outcomeBroken("a\nb\tc", rule)).toBeUndefined();
	expect(
		drawnCase("dup-charge", "a\u0007", undefined, "plain words"),
	).toContain('<span class="hint r">plain words</span>');
	expect(wordsLine([])).toBe(
		"none: no message or answer of a person is among its facts",
	);
});
