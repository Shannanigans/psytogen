import { createHash } from "node:crypto";
import {
	type AnyFlow,
	OPEN_STATES,
	type PostgresStore,
	type Refusal,
	type StoreError,
} from "@psytogen/flow";
import {
	type Manifest,
	MIGRATION_WORDS,
	type MigrationForm,
	type MigrationWay,
	type Outline,
} from "@psytogen/mapper";
import { Effect } from "effect";
import { eachCrossed, type FlowOf, flowNamed } from "./migrate.js";
import { changeWords, type OutlineChange, outlineChange } from "./outlines.js";
import { cut, listed, NAMED, oneLine } from "./text.js";
import type { FlowVersions } from "./versions.js";

export type Crossing =
	| { readonly found: "carried" }
	| {
			readonly found: "refused";
			readonly refused: number;
			readonly from: readonly string[];
	  }
	| { readonly found: "untried"; readonly ways: readonly MigrationWay[] }
	| { readonly found: "unstated"; readonly from: readonly string[] }
	| { readonly found: "unread" }
	| { readonly found: "gone" };

const STOPS: Readonly<Record<Crossing["found"], boolean>> = {
	carried: false,
	untried: false,
	refused: true,
	unstated: true,
	unread: true,
	gone: true,
};

export type PlannedFlow = {
	readonly flow: string;
	readonly current?: string;
	readonly delivery: boolean;
	readonly from: readonly string[];
	readonly open: number;
	readonly crossing: Crossing;
};

export type ChangedFlow = OutlineChange & {
	readonly flow: string;
	readonly version: string;
	readonly open: number;
	readonly change: string;
};

export type MigrationLeft =
	| "all"
	| "nothing"
	| "at work"
	| "not known"
	| "another text";

export type FailedBefore = {
	readonly name: string;
	readonly left: Exclude<MigrationLeft, "all"> | "nothing, marked";
};

export type DatabaseMigrations = {
	readonly toApply: readonly string[];
	readonly failed: readonly string[];
};

export type LeftInPart = {
	readonly name: string;
	readonly form: Exclude<MigrationForm, { form: "whole" }>;
};

export const mendable = (
	form: MigrationForm,
): LeftInPart["form"] | undefined =>
	form.form === "whole" || (form.form === "apart" && form.alone)
		? undefined
		: form;

export type Plan = {
	readonly flows: readonly PlannedFlow[];
	readonly changed: readonly ChangedFlow[];
	readonly uncompared: readonly string[];
	readonly unreadable: readonly string[];
	readonly toApply: readonly string[];
	readonly failed: readonly FailedBefore[];
	readonly tooSoon: readonly string[];
	readonly left: readonly LeftInPart[];
	readonly rebuilds: readonly string[];
	readonly projected: readonly string[];
	readonly unset: readonly string[] | undefined;
	readonly steps: readonly string[] | undefined;
	readonly host: string | undefined;
};

const listUnder = (text: string, heading: RegExp): string[] => {
	const lines = text.split("\n");
	const at = lines.findIndex((line) => heading.test(line));
	if (at < 0) return [];
	const rest = lines.slice(at + 1);
	const end = rest.findIndex((line) => line.trim() === "");
	return rest.slice(0, end < 0 ? undefined : end).map((line) => line.trim());
};

export const migrationsIn = (text: string): DatabaseMigrations | undefined => {
	const migrations = {
		toApply: listUnder(text, /not yet been applied:$/),
		failed: listUnder(text, /have failed:$/),
	};
	return Object.values(migrations).some((names) => names.length > 0)
		? migrations
		: undefined;
};

export const rebuildsIn = (manifest: Manifest, sql: string): string[] => {
	const tables = new Set(
		[...sql.matchAll(/\bTABLE (?:IF (?:NOT )?EXISTS )?"([^"]+)"/g)].map(
			([, table]) => table,
		),
	);
	return manifest.modules.flatMap((m) =>
		(m.readModels ?? [])
			.filter((model) => model.tables.some((table) => tables.has(table)))
			.map((model) => `${m.name}.${model.name}`),
	);
};

export const comparedFlows = (
	versions: readonly FlowVersions[],
	before: Outline | undefined,
	now: Outline,
): Pick<Plan, "changed" | "uncompared"> => {
	const changed: ChangedFlow[] = [];
	const uncompared: string[] = [];
	for (const { flow, current, versions: at } of versions) {
		const is = now.flows[flow];
		const open = at.find(({ version }) => version === current)?.open ?? 0;
		if (is === undefined || open === 0) continue;
		const was = before?.flows[flow];
		if (was?.version !== is.version) {
			uncompared.push(flow);
			continue;
		}
		const lines = outlineChange(was, is);
		if (lines === undefined) continue;
		const both = JSON.stringify([was.lines, is.lines]);
		changed.push({
			flow,
			version: is.version,
			open,
			...lines,
			change: `${flow}:${createHash("sha256").update(both).digest("hex").slice(0, 8)}`,
		});
	}
	return { changed, uncompared };
};

export const changedProjections = (
	before: Outline | undefined,
	now: Outline,
): string[] =>
	Object.entries(now.projections).flatMap(([name, digest]) => {
		const was = before?.projections[name];
		return was === undefined || was === digest ? [] : [name];
	});

export const stepsIn = (script: string): string[] =>
	[...script.matchAll(/^\s*step "([^"]+)"/gm)].flatMap(([, name]) =>
		name === undefined ? [] : [name],
	);

export type Rollout = {
	readonly title: string;
	readonly runsBefore: boolean;
	readonly overlap: number | undefined;
	readonly queues: boolean;
	readonly failed: string;
};

export const hostText = ({
	title,
	runsBefore,
	overlap,
	queues,
	failed,
}: Rollout): string =>
	[
		title,
		runsBefore
			? "runs the steps before this version starts"
			: "runs no steps itself: run deploy/pre-deploy.sh by hand first",
		overlap === 0
			? "ends the older version first"
			: `runs both versions at once ${overlap === undefined ? "for a time it does not state" : `for ${overlap} s at most`}`,
		queues
			? "queues deploys"
			: "does not queue deploys: a second waits for its turn in the steps",
		`where one fails, ${failed}`,
	].join(" · ");

const dryRun = (
	store: PostgresStore,
	definition: AnyFlow,
	databaseUrl: string,
	from: readonly string[],
): Effect.Effect<Crossing, Refusal | StoreError> =>
	Effect.gen(function* () {
		let refused = 0;
		yield* eachCrossed(store, definition, { apply: false }, databaseUrl, {
			migrated: () => Effect.void,
			refused: (_, id) =>
				Effect.map(store.instance(id), (row) => {
					if (row !== undefined && isOpen(row.state)) refused += 1;
				}),
		});
		return refused === 0
			? { found: "carried" }
			: { found: "refused", refused, from };
	});

const isOpen = (state: string): boolean =>
	(OPEN_STATES as readonly string[]).includes(state);

export const plannedFlows = (
	store: PostgresStore,
	manifest: Manifest,
	versions: readonly FlowVersions[],
	flowOf: FlowOf,
	{ databaseUrl, tried }: { databaseUrl: string; tried: boolean },
): Effect.Effect<PlannedFlow[], Refusal | StoreError> =>
	Effect.gen(function* () {
		const deliveries = new Set(
			manifest.modules.flatMap((m) =>
				(m.gateways ?? []).map(({ delivery }) => delivery?.name),
			),
		);
		const planned: PlannedFlow[] = [];
		for (const each of versions) {
			const older = each.versions.filter(
				(v) => v.open > 0 && v.version !== each.current,
			);
			if (older.length === 0) continue;
			planned.push({
				flow: each.flow,
				...(each.current === undefined ? {} : { current: each.current }),
				delivery: deliveries.has(each.flow),
				from: older.map((v) => v.version),
				open: older.reduce((sum, v) => sum + v.open, 0),
				crossing:
					each.module === undefined
						? { found: "gone" }
						: each.current === undefined
							? { found: "unread" }
							: tried
								? yield* dryRun(
										store,
										yield* flowNamed(flowOf, each.flow),
										databaseUrl,
										unstatedIn(older),
									)
								: statedOf(older),
			});
		}
		return planned;
	});

const unstatedIn = (older: FlowVersions["versions"]): string[] =>
	older.flatMap((v) => (v.migration === undefined ? [v.version] : []));

const statedOf = (older: FlowVersions["versions"]): Crossing => {
	const from = unstatedIn(older);
	return from.length > 0
		? { found: "unstated", from }
		: { found: "untried", ways: older.flatMap((v) => v.migration ?? []) };
};

const unstatedText = (
	{ flow, delivery }: PlannedFlow,
	from: readonly string[],
): string =>
	delivery
		? `a delivery, which no migration carries from version ${from.join(", ")}; next: let them end under the code that runs them, or end each (psytogen end <flow id> --reason <text>)`
		: `no migration stated from version ${from.join(", ")}; next: psytogen add migration ${flow} --from ${from[0]}`;

const saidOf = (planned: PlannedFlow): string => {
	const { flow, open, crossing } = planned;
	switch (crossing.found) {
		case "carried":
			return `${open} open, each carried by a migration; psytogen migrate ${flow} --apply carries them`;
		case "untried":
			return `${open} open, a migration ${[...new Set(crossing.ways)].map((way) => MIGRATION_WORDS[way]).join(", another ")}, not tried: it is by a plan run again once the database's own are applied`;
		case "refused":
			return `${open} open, ${crossing.refused} not carried: ${crossing.from.length > 0 ? unstatedText(planned, crossing.from) : `the migration stated refuses ${crossing.refused === 1 ? "it" : "them"}; next: psytogen migrate ${flow} says why of each, and writes nothing`}`;
		case "unstated":
			return `${open} open, ${unstatedText(planned, crossing.from)}`;
		case "unread":
			return `${open} open, this code's version not read; next: psytogen check says the form to write it in`;
		case "gone":
			return `${open} open, not in this code; next: restore the flow, or end each (psytogen end <flow id> --reason <text>)`;
	}
};

const flowLine = (planned: PlannedFlow): string => {
	const { flow, from, current } = planned;
	return oneLine(
		`  ${flow} · version ${from.join(", ")}${current === undefined ? "" : ` to ${current}`} · ${saidOf(planned)}`,
	);
};

const changedLine = (each: ChangedFlow, safe: boolean): string => {
	const { flow, version, open, change } = each;
	return oneLine(
		[`  ${flow}`, `version ${version}`, `${open} open`, changeWords(each)].join(
			" · ",
		) +
			(safe
				? "; named safe"
				: `; next: raise its version, then psytogen add migration ${flow} --from ${version}; or, where what is open may go on by this code, --safe-change ${change}`),
	);
};

const unreplaced = (
	stayPaused: string | undefined,
	toApply: readonly string[],
): string => {
	if (stayPaused === undefined)
		return "the older one serves again 5 minutes after the steps, or at once if restarted, over the database as they left it, one an earlier deploy keeps paused too";
	const stays = `stays paused, started again too, until node backend/deploy/pause.ts end (--stay-paused ${stayPaused})`;
	return toApply.includes(stayPaused)
		? `the older one ${stays}`
		: `an older one without that migration, applied already, ${stays}; one that has it serves again 5 minutes after the steps`;
};

const leftLine = ({ name, form }: LeftInPart): string =>
	form.form === "loose"
		? `${name}: where one of its ${form.statements} statements fails, those before it stay; next: while no database you keep has it, put them all between one BEGIN; and one COMMIT;`
		: `${name}: ${form.statement} cannot stand in one transaction with the rest; next: give it a migration of its own, with no BEGIN;`;

const RESOLVE = "pnpm --filter ./backend exec prisma migrate resolve";

const FAILED_BEFORE: Readonly<
	Record<FailedBefore["left"], (name: string) => string>
> = {
	nothing: () =>
		"nothing of it is left; next: --mark-undone marks it rolled back, as deploy/pre-deploy.sh does",
	"nothing, marked": () =>
		"nothing of it is left, and it is now marked rolled back, so it is applied again",
	"at work": () =>
		"its transaction is still at work in Postgres; next: again once that has ended",
	"not known": (name) =>
		`what is left of it is not known, since it does not end its own record, or acts outside its transaction; next: take back what it made, then ${RESOLVE} --rolled-back ${name}`,
	"another text": (name) =>
		`this code does not hold it as it was applied, so what is left of it is not known; next: deploy the code that does, or take back what it made, then ${RESOLVE} --rolled-back ${name}`,
};

const failedLine = ({ name, left }: FailedBefore): string =>
	`  failed before: ${name}: ${FAILED_BEFORE[left](name)}`;

const leftLines = (left: readonly LeftInPart[]): string[] => [
	...left.slice(0, NAMED).map((each) => `  ${oneLine(leftLine(each))}`),
	...(left.length > NAMED
		? [`  and ${left.length - NAMED} more that would leave part of themselves`]
		: []),
];

export const TRIED_WITHIN = { deploy: 60_000, byHand: 5_000 } as const;

export type Tried =
	| "went through"
	| { readonly within: number }
	| { readonly outside: string }
	| {
			readonly why: string;
			readonly statement: string;
			readonly at: number;
			readonly of: number;
	  };

export const whyOf = (error: unknown): string | undefined => {
	let at = error;
	for (let depth = 0; depth < 8; depth += 1) {
		if (typeof at !== "object" || at === null) return undefined;
		const { code, message, cause, reason } = at as Record<string, unknown>;
		if (
			typeof code === "string" &&
			/^(?=.*\d)[0-9A-Z]{5}$/.test(code) &&
			typeof message === "string"
		) {
			const said = code.startsWith("22")
				? message.replace(/["«»„“”].*["«»„“”]/s, '"…"')
				: message;
			return `${oneLine(said)} (${code})`;
		}
		at = cause ?? reason;
	}
	return undefined;
};

export type Failed = {
	readonly name: string;
	readonly form: MigrationForm;
	readonly left: Exclude<FailedBefore["left"], "another text">;
	readonly tried?: Tried;
};

export const whyFailedText = (
	failed: Failed | undefined,
): { readonly text: string; readonly code: 0 | 1 } =>
	failed === undefined
		? {
				text: "no migration of the database is recorded as failed; where Prisma lost its connection, deploy again",
				code: 0,
			}
		: { text: whyLines(failed).map(oneLine).join("\n"), code: 1 };

const answered = (tried: Tried): string => {
	if (tried === "went through")
		return "run once more, and undone, it went through: what stopped it has passed, a lock or a lost connection";
	if ("within" in tried)
		return `run once more, it had not ended in ${tried.within / 1000} s and was undone; Postgres's own log holds why`;
	if ("outside" in tried)
		return `it was not run once more, since ${tried.outside} would not be undone; Postgres's own log holds why`;
	const { why, statement, at, of } = tried;
	return `${why}, at ${at === of ? "its COMMIT" : `statement ${at} of ${of - 1}: ${cut(statement)}`}`;
};

const whyLines = ({ name, form, left, tried }: Failed): string[] => {
	const failed = `migration ${name} failed`;
	const mark = (as: "rolled-back" | "applied") => `${RESOLVE} --${as} ${name}`;
	if (left === "at work")
		return [
			`${failed}: Prisma lost it, and its transaction is still at work in Postgres`,
			"what is left of it is not known until that has ended; next: deploy this code again then",
		];
	const why = `${failed}: ${tried === undefined ? "Prisma says why" : answered(tried)}`;
	if (left === "nothing")
		return [
			why,
			"nothing of it is left; next: psytogen plan --mark-undone, then correct it and apply it again",
		];
	if (left === "nothing, marked")
		return [
			why,
			"nothing of it is left, and it is now marked rolled back; next: correct it, then apply it again",
		];
	if (
		form.form === "loose" ||
		(form.form === "apart" && form.within.length === 0)
	)
		return [
			why,
			`it is not undone: what it made before it failed stays; next: take that back, correct it, then ${mark("rolled-back")}`,
		];
	return [
		why,
		`it is one transaction, so nothing of it is left, or, only where the connection was lost as it ended, all of it is there; next: correct it, then ${mark("rolled-back")}; or, where all of it is there, leave it as it is and, from the code that holds it, ${mark("applied")}`,
	];
};

export type PlanVerdict = {
	readonly verdict: "clear" | "not tried" | "stops";
	readonly stops: readonly string[];
	readonly untried: readonly string[];
	readonly leftWaiting: readonly string[];
	readonly namedSafe: readonly string[];
	readonly idle: readonly string[];
	readonly spent: readonly string[];
};

export const planVerdict = (
	{ flows, changed, unreadable, failed, tooSoon }: Plan,
	leaveWaiting: readonly string[],
	safeChanges: readonly string[],
): PlanVerdict => {
	const waiting = flows.filter(({ crossing }) => STOPS[crossing.found]);
	const stopped = waiting.filter(({ flow }) => !leaveWaiting.includes(flow));
	const left = waiting.filter(({ flow }) => leaveWaiting.includes(flow));
	const idle = leaveWaiting.filter(
		(name) => !waiting.some(({ flow }) => flow === name),
	);
	const safe = changed.filter(({ change }) => safeChanges.includes(change));
	const unsaid = changed.filter((each) => !safe.includes(each));
	const spent = safeChanges.filter(
		(named) => !changed.some(({ change }) => change === named),
	);
	const untried = flows.filter(({ crossing }) => crossing.found === "untried");
	const marked = failed.filter(({ left }) => left === "nothing, marked");
	const stops = [
		...(failed.length === marked.length
			? []
			: ["a migration of the database failed before; next: as its line says"]),
		...(tooSoon.length === 0
			? []
			: [
					`${tooSoon.join(", ")} would end Prisma's record before its own last statement, and pass for applied where that one fails; next: put every statement after the block that ends the record, between one BEGIN; and one COMMIT;, or take the block out`,
				]),
		...(unreadable.length === 0
			? []
			: [
					"this code cannot read facts the journal holds; next: state the upcaster missing, or deploy code that reads them",
				]),
		...(stopped.length === 0
			? []
			: [
					`no server would run what is open of ${stopped.map(({ flow }) => flow).join(", ")}; next: as each line says, or leave them waiting: ${stopped.map(({ flow }) => `--leave-waiting ${flow}`).join(" ")}`,
				]),
		...(unsaid.length === 0
			? []
			: [
					`what is open of ${unsaid.map(({ flow }) => flow).join(", ")} would go on by changed code, its version the same; next: as each line says`,
				]),
	];
	return {
		verdict:
			stops.length > 0 ? "stops" : untried.length > 0 ? "not tried" : "clear",
		stops,
		untried: untried.map(({ flow }) => flow),
		leftWaiting: left.map(({ flow }) => flow),
		namedSafe: safe.map(({ change }) => change),
		idle,
		spent,
	};
};

export const planText = (
	plan: Plan,
	leaveWaiting: readonly string[],
	stayPaused?: string,
	safeChanges: readonly string[] = [],
): { readonly text: string; readonly code: 0 | 1 } => {
	const {
		flows,
		changed,
		uncompared,
		unreadable,
		toApply,
		failed,
		tooSoon,
		left: parts,
		rebuilds,
		projected,
		unset,
		steps,
		host,
	} = plan;
	const {
		leftWaiting,
		namedSafe,
		idle,
		spent,
		untried,
		stops: reasons,
	} = planVerdict(plan, leaveWaiting, safeChanges);
	const marked = failed.some(({ left }) => left === "nothing, marked");
	const written = marked ? "that mark alone written" : "nothing written";
	const lines = [
		`flows with instances open at another version: ${flows.length === 0 ? "none" : flows.length}`,
		...flows.map(flowLine),
		...(changed.length === 0
			? []
			: [
					`flows changed with their version the same: ${changed.length}`,
					...changed.map((each) =>
						changedLine(each, namedSafe.includes(each.change)),
					),
				]),
		...(uncompared.length === 0
			? []
			: [
					`flows not compared, no deploy having kept what they were at this version: ${listed(uncompared)}; next: where you changed one, what is open of it goes on by this code: raise its version unless it may`,
				]),
		`facts this code cannot read: ${listed(unreadable)}`,
		`the database's migrations to apply: ${listed(toApply)}`,
		...leftLines(
			parts.filter(
				({ name, form }) => form.form !== "loose" || !tooSoon.includes(name),
			),
		),
		...failed.map((each) => oneLine(failedLine(each))),
		`read models to rebuild once this version runs: ${listed(rebuilds)}`,
		...(projected.length === 0
			? []
			: [`  projection changed since the last deploy: ${listed(projected)}`]),
		`settings not set here: ${unset === undefined ? "not read" : listed(unset)}`,
		`steps before this version starts: ${steps === undefined ? "no deploy/pre-deploy.sh; psytogen add deploy writes one" : steps.join(" · ") || "none in deploy/pre-deploy.sh"}`,
		...(host === undefined ? [] : [`host: ${host}`]),
		...(steps === undefined
			? []
			: [
					`where this version never starts: ${unreplaced(stayPaused, toApply)}`,
				]),
		...(leftWaiting.length === 0
			? []
			: [`left waiting: ${leftWaiting.join(", ")}`]),
		...idle.map(
			(name) =>
				`--leave-waiting ${name}: nothing of it would wait; next: take it out`,
		),
		...spent.map((named) =>
			oneLine(
				`--safe-change ${named}: no such change is in this deploy; next: take it out`,
			),
		),
		reasons.length > 0
			? `plan: stops: ${reasons.join("; and ")}`
			: untried.length > 0
				? `plan: nothing stops it yet, ${untried.join(", ")} not tried: run it again once the database's migrations are applied; ${written}`
				: `plan: clear${leftWaiting.length === 0 ? "" : ", but for what is left waiting"}; ${written}`,
	];
	return { text: lines.join("\n"), code: reasons.length === 0 ? 0 : 1 };
};
