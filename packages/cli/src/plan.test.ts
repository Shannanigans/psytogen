import type { Manifest, Outline } from "@psytogen/mapper";
import { expect, test } from "vitest";
import {
	type Crossing,
	changedProjections,
	comparedFlows,
	mendable,
	migrationsIn,
	type Plan,
	planText,
	rebuildsIn,
	stepsIn,
	type Tried,
	whyFailedText,
	whyOf,
} from "./plan.js";

const planOf = (crossing: Crossing, failed: Plan["failed"] = []): Plan => ({
	flows: [
		{
			flow: "Order.fulfil",
			current: "2",
			delivery: false,
			from: ["1"],
			open: 3,
			crossing,
		},
	],
	changed: [],
	uncompared: [],
	unreadable: [],
	toApply: ["1_note"],
	failed,
	tooSoon: [],
	left: [],
	rebuilds: [],
	projected: [],
	unset: ["MAIL_FROM"],
	host: undefined,
	steps: ["the plan"],
});

test("a deploy stops for each crossing no server would finish and goes on past the one its flow is named to leave, never past a migration that failed", () => {
	const crossings: [Crossing, 0 | 1][] = [
		[{ found: "carried" }, 0],
		[{ found: "untried", ways: ["transform"] }, 0],
		[{ found: "refused", refused: 2, from: [] }, 1],
		[{ found: "unstated", from: ["1"] }, 1],
		[{ found: "unread" }, 1],
		[{ found: "gone" }, 1],
	];
	for (const [crossing, code] of crossings) {
		const left = ["Order.fulfil"];
		expect([crossing, planText(planOf(crossing), []).code]).toEqual([
			crossing,
			code,
		]);
		expect(planText(planOf(crossing), left).code).toBe(0);
		for (const [state, stops] of [
			["nothing, marked", 0],
			["nothing", 1],
			["at work", 1],
			["not known", 1],
			["another text", 1],
		] as const)
			expect([
				state,
				planText(planOf(crossing, [{ name: "0_a", left: state }]), left).code,
			]).toEqual([state, stops]);
	}
	const early = { ...planOf({ found: "carried" }), tooSoon: ["1_note"] };
	expect(planText(early, []).code).toBe(1);
	expect(planText(early, []).text).toContain(
		"plan: stops: 1_note would end Prisma's record before",
	);
	expect(planText(planOf({ found: "carried" }), ["Order.fulfil"]).text).toBe(
		[
			"flows with instances open at another version: 1",
			"  Order.fulfil · version 1 to 2 · 3 open, each carried by a migration; psytogen migrate Order.fulfil --apply carries them",
			"facts this code cannot read: none",
			"the database's migrations to apply: 1_note",
			"read models to rebuild once this version runs: none",
			"settings not set here: MAIL_FROM",
			"steps before this version starts: the plan",
			"where this version never starts: the older one serves again 5 minutes after the steps, or at once if restarted, over the database as they left it, one an earlier deploy keeps paused too",
			"--leave-waiting Order.fulfil: nothing of it would wait; next: take it out",
			"plan: clear; nothing written",
		].join("\n"),
	);
});

test("a plan says what it left untried or waiting, stops on a fact this code cannot read, and names no instance", () => {
	const last = (plan: Plan, left: string[] = []) =>
		planText(plan, left).text.split("\n").at(-1);
	const untried = planOf({ found: "untried", ways: ["transform"] });
	expect(last(untried)).toContain(
		"nothing stops it yet, Order.fulfil not tried",
	);
	const refused = planOf({ found: "refused", refused: 2, from: [] });
	expect(last(refused, ["Order.fulfil"])).toBe(
		"plan: clear, but for what is left waiting; nothing written",
	);
	expect(planText(refused, []).text).toContain(
		"3 open, 2 not carried: the migration stated refuses them; next: psytogen migrate Order.fulfil says why of each",
	);
	const [sms] = planOf({ found: "refused", refused: 1, from: ["0"] }).flows;
	const delivery = {
		...refused,
		flows: sms ? [{ ...sms, delivery: true }] : [],
	};
	expect(planText(delivery, []).text).not.toContain("add migration");
	const ahead = {
		...planOf({ found: "carried" }),
		unreadable: ["Order.Placed at version 2"],
	};
	expect(planText(ahead, ["Order.fulfil"]).code).toBe(1);
	const staying = (named: string) =>
		planText(untried, [], named).text.match(/never starts: (.*)/)?.[1];
	expect(staying("1_note")).toMatch(/^the older one stays paused/);
	expect(staying("0_a")).toMatch(/^an older one without that migration/);
	expect(planText({ ...ahead, steps: undefined }, []).text).toContain(
		"no deploy/pre-deploy.sh; psytogen add deploy writes one",
	);
});

test("Prisma's status is read by its lists, and nothing is made of an answer with none", () => {
	const head = "13 migrations found in prisma/migrations\n";
	expect(
		migrationsIn(
			`${head}Following migrations have not yet been applied:\n1_a\n2_b\n\nTo apply migrations in development run prisma migrate dev.\n`,
		),
	).toEqual({ toApply: ["1_a", "2_b"], failed: [] });
	expect(
		migrationsIn(
			`${head}Following migration have failed:\n2_b\n\nDuring development if`,
		),
	).toEqual({ toApply: [], failed: ["2_b"] });
	expect(migrationsIn("Error: P1001: Can't reach database")).toBeUndefined();
});

test("a read model is to rebuild where a migration makes or alters its table, and the script's steps are read by their names", () => {
	const manifest = {
		modules: [
			{
				name: "Order",
				readModels: [
					{ name: "totals", tables: ["totals"] },
					{ name: "shelf", tables: ["shelf"] },
				],
			},
		],
	} as unknown as Manifest;
	const sql = 'ALTER TABLE "totals" ADD COLUMN "n" INTEGER;';
	expect(rebuildsIn(manifest, sql)).toEqual(["Order.totals"]);
	expect(rebuildsIn(manifest, 'CREATE INDEX "x" ON "shelf"("n");')).toEqual([]);
	expect(stepsIn('step() {\n}\nstep "a b" run\n# step "no" run\n')).toEqual([
		"a b",
	]);
});

test("the plan names a migration that would leave part of itself where writing it otherwise would not, and what to write, five at most, and stops for none", () => {
	const plan = planOf({ found: "carried" });
	const lines = (left: Plan["left"]) => {
		const { text, code } = planText({ ...plan, left }, []);
		return [
			code,
			...text.split("\n").filter((line) => /^ {2}(?!Order)/.test(line)),
		];
	};
	expect(
		lines([
			{ name: "2_b", form: { form: "loose", statements: 3 } },
			{
				name: "4_d",
				form: { form: "apart", within: [], statement: "VACUUM", alone: false },
			},
		]),
	).toEqual([
		0,
		"  2_b: where one of its 3 statements fails, those before it stay; next: while no database you keep has it, put them all between one BEGIN; and one COMMIT;",
		"  4_d: VACUUM cannot stand in one transaction with the rest; next: give it a migration of its own, with no BEGIN;",
	]);
	const loose = { form: "loose", statements: 3 } as const;
	const early = { ...plan, tooSoon: ["2_b"] };
	expect(
		planText({ ...early, left: [{ name: "2_b", form: loose }] }, []).text,
	).toBe(planText(early, []).text);
	const apart = { form: "apart", within: [], statement: "VACUUM" } as const;
	expect(mendable({ ...apart, alone: true })).toBeUndefined();
	expect(mendable({ ...apart, alone: false })).toBeDefined();
	expect(mendable({ form: "whole", within: [] })).toBeUndefined();
	expect(
		lines(
			Array.from({ length: 7 }, (_, n) => ({
				name: `${n}_n`,
				form: { form: "loose", statements: 2 } as const,
			})),
		).at(-1),
	).toBe("  and 2 more that would leave part of themselves");
});

test("why a migration failed is Postgres's words and code, its detail and a value it could not convert left out, and nothing is made of what is not Postgres's", () => {
	const by = (fields: object) =>
		whyOf(new Error("query", { cause: { reason: { cause: fields } } }));
	expect(
		by({
			code: "23505",
			message: 'could not create unique index "user_email_key"',
			detail: "Key (email)=(ada@example.com) is duplicated.",
		}),
	).toBe('could not create unique index "user_email_key" (23505)');
	expect(
		by({
			code: "22P02",
			message: 'invalid input syntax for type integer: "ada "of" x"',
		}),
	).toBe('invalid input syntax for type integer: "…" (22P02)');
	expect(
		by({
			code: "22P02",
			message: "ungültige Eingabesyntax für Typ integer: »ada«",
		}),
	).toBe('ungültige Eingabesyntax für Typ integer: "…" (22P02)');
	expect(by({ code: "EPIPE", message: "write EPIPE" })).toBeUndefined();
	const whole = { form: "whole", within: [{ text: "", words: "" }] } as const;
	const said = (
		tried?: Tried,
		left: NonNullable<
			Parameters<typeof whyFailedText>[0]
		>["left"] = "not known",
	) =>
		whyFailedText({
			name: "2_b",
			form: whole,
			left,
			...(tried === undefined ? {} : { tried }),
		}).text;
	const no = (at: number) =>
		said({ why: "no (42P01)", statement: "DROP TABLE a", at, of: 3 });
	expect(no(2)).toContain(
		"2_b failed: no (42P01), at statement 2 of 2: DROP TABLE a\nit is one",
	);
	expect(no(3)).toContain("at its COMMIT\nit is one");
	expect(said({ within: 5_000 })).toContain("not ended in 5 s");
	expect(said({ outside: "setval" })).toContain("since setval would not");
	for (const one of [no(2), said("went through"), said()]) {
		expect(one).toContain(
			"nothing of it is left, or, only where the connection was lost as it ended, all of it is there",
		);
		expect(one).toMatch(/--rolled-back 2_b; or, .* --applied 2_b$/);
	}
	expect(said("went through", "nothing")).toMatch(
		/\nnothing of it is left; .*--mark-undone/,
	);
	expect(said("went through", "nothing, marked")).toMatch(
		/\nnothing of it is left, and it is now marked rolled back;/,
	);
	expect(said(undefined, "at work")).not.toContain("nothing of it");
	const part = {
		name: "2_b",
		form: { form: "loose", statements: 2 },
		left: "not known",
	} as const;
	expect(whyFailedText(part).text).toContain("is not undone");
	expect([whyFailedText(part).code, whyFailedText(undefined).code]).toEqual([
		1, 0,
	]);
});

const outline = (lines: string[], version = "1", digest = "a"): Outline => ({
	form: 1,
	flows: { "Order.fulfil": { version, lines } },
	projections: { "Order.totals": digest },
});

test("a flow is changed where its outline differs at one version with instances open at it, and a change named safe is that one alone; one the last deploy kept nothing of at that version is told, stopping nothing", () => {
	const changedFlows = (...given: Parameters<typeof comparedFlows>) =>
		comparedFlows(...given).changed;
	const open = (version: string, count: number) => [
		{
			flow: "Order.fulfil",
			module: "Order",
			current: version,
			versions: [{ version, open: count }],
		},
	];
	const was = outline(["step make", "wait approval", "answer"]);
	const is = outline(["step make", "timer cool", "answer"]);
	const [changed, ...more] = changedFlows(open("1", 2), was, is);
	if (changed === undefined) throw new Error("not changed");
	expect(more).toEqual([]);
	expect(changedFlows(open("1", 0), was, is)).toEqual([]);
	expect(changedFlows(open("1", 2), was, was)).toEqual([]);
	for (const kept of [undefined, outline(["answer"], "0")])
		expect(comparedFlows(open("1", 2), kept, is)).toEqual({
			changed: [],
			uncompared: ["Order.fulfil"],
		});
	expect(comparedFlows(open("1", 0), undefined, is).uncompared).toEqual([]);
	expect(changedFlows(open("2", 2), was, outline(["answer"], "2"))).toEqual([]);

	const plan = {
		...planOf({ found: "carried" }),
		flows: [],
		changed: [changed],
	};
	const stopped = planText(plan, []);
	expect(stopped.code).toBe(1);
	expect(stopped.text).toContain(
		`  Order.fulfil · version 1 · 2 open · no longer: wait approval · new: timer cool; next: raise its version, then psytogen add migration Order.fulfil --from 1; or, where what is open may go on by this code, --safe-change ${changed.change}`,
	);
	expect(planText(plan, ["Order.fulfil"]).code).toBe(1);
	const unknown = planText(
		{ ...plan, changed: [], uncompared: ["Order.fulfil"] },
		[],
	);
	expect(unknown.code).toBe(0);
	expect(unknown.text).toContain(
		"flows not compared, no deploy having kept what they were at this version: Order.fulfil; next: ",
	);
	const named = planText(plan, [], undefined, [changed.change]);
	expect(named.code).toBe(0);
	expect(named.text).toContain("new: timer cool; named safe");
	const [later] = changedFlows(open("1", 2), is, was);
	const stale = planText(plan, [], undefined, [later?.change ?? ""]);
	expect(stale.code).toBe(1);
	expect(stale.text).toContain("no such change is in this deploy");

	const [moved] = changedFlows(
		open("1", 1),
		outline(["if input.big", "  step a", "step b"]),
		outline(["if input.big", "step a", "  step b"]),
	);
	expect(
		planText({ ...plan, changed: moved ? [moved] : [] }, []).text,
	).toContain("the same steps, in another order or under another condition");
});

test("a stored read model is changed where its projection's digest differs, and one that is new is not", () => {
	const was = outline([]);
	expect(changedProjections(was, outline([], "1", "b"))).toEqual([
		"Order.totals",
	]);
	expect(changedProjections(was, was)).toEqual([]);
	expect(changedProjections({ ...was, projections: {} }, was)).toEqual([]);
	expect(changedProjections(undefined, was)).toEqual([]);
});
