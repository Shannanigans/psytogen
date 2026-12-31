import type { Manifest } from "./manifest.js";
import { compareText } from "./text.js";
import type { StartPlace } from "./vocabulary.js";

export type Reacher = { service: string; admits?: string };

export type FlowReach = {
	started: (Reacher & { at: StartPlace })[];
	messaged: (Reacher & { at: StartPlace })[];
	signalled: (Reacher & { wait?: string; ownRule?: true })[];
};

const byService = (a: Reacher, b: Reacher) => compareText(a.service, b.service);

export function flowReach(
	manifest: Pick<Manifest, "modules">,
): Map<string, FlowReach> {
	const reach = new Map<string, FlowReach>();
	const of = (flow: string): FlowReach => {
		const held = reach.get(flow) ?? {
			started: [],
			messaged: [],
			signalled: [],
		};
		reach.set(flow, held);
		return held;
	};
	const toAgents: Reacher[] = [];
	for (const m of manifest.modules)
		for (const v of m.services ?? []) {
			const who: Reacher = {
				service: `${m.name}.${v.name}`,
				...(v.admits === undefined ? {} : { admits: v.admits }),
			};
			for (const s of v.starts ?? [])
				of(s.flow).started.push({ ...who, at: s.at });
			for (const to of v.messages ?? [])
				if (to === "agent:<id>") toAgents.push(who);
				else of(to).messaged.push({ ...who, at: "<flow>:<id>" });
			if (v.flow !== undefined)
				of(v.flow).signalled.push({
					...who,
					...(v.wait === undefined ? {} : { wait: v.wait }),
					...(v.ownRule === undefined ? {} : { ownRule: v.ownRule }),
				});
		}
	for (const [, r] of reach) {
		if (r.started.some((s) => s.at === "agent:<id>"))
			r.messaged.push(
				...toAgents.map((who) => ({ ...who, at: "agent:<id>" as const })),
			);
		r.started.sort(byService);
		r.messaged.sort(byService);
		r.signalled.sort(byService);
	}
	return reach;
}

const named = (r: Reacher) =>
	r.admits === undefined ? r.service : `${r.service} (${r.admits})`;

const listed = (list: readonly Reacher[]) =>
	list.length === 0 ? undefined : list.map(named).join(", ");

const partyAt = (at: StartPlace, flow: string): string =>
	at === "agent:<id>" ? "agent:<id>" : `flow:${flow}:<id>`;

export function flowReachFacts(
	flow: {
		readonly name?: string;
		readonly actsFor?: string | undefined;
		readonly waits?: Readonly<Record<string, { readonly answer: string }>>;
	},
	reach: FlowReach | undefined,
): (readonly [string, string])[] {
	const sending = (s: Reacher & { wait?: string; ownRule?: true }) => {
		if (s.wait === undefined) return named(s);
		const answer =
			s.ownRule === undefined ? flow.waits?.[s.wait]?.answer : s.admits;
		return `${s.service} sending ${s.wait}${answer === undefined ? "" : ` (${answer})`}`;
	};
	const agentType = flow.actsFor !== undefined;
	const place = (at: StartPlace): string | undefined => {
		const started = (reach?.started ?? []).filter((s) => s.at === at);
		const messaged = (reach?.messaged ?? []).filter((s) => s.at === at);
		if (started.length === 0) return undefined;
		return [
			`started by ${listed(started)}`,
			...(messaged.length === 0
				? []
				: [`sent messages by ${listed(messaged)}`]),
			...(agentType
				? [`the inbox of ${partyAt(at, flow.name ?? "<flow>")}`]
				: []),
		].join("; ");
	};
	const signalled = reach?.signalled ?? [];
	const control = (wait: string) => {
		const sends = signalled.filter((s) => s.wait === wait);
		return sends.length === 0 ? undefined : sends.map(sending).join(", ");
	};
	const others = signalled.filter(
		(s) => s.wait !== "end" && s.wait !== "retry",
	);
	const rows: (readonly [string, string | undefined])[] = [
		["runs at an agent's id", place("agent:<id>")],
		[
			agentType ? "runs as conversations" : "runs at its id",
			place("<flow>:<id>"),
		],
		["stopped by", control("end")],
		["resumed by", control("retry")],
		[
			"signalled by",
			others.length === 0 ? undefined : others.map(sending).join(", "),
		],
		["replies", agentType ? "a message to its sender's inbox" : undefined],
	];
	return rows.flatMap(([name, value]) =>
		value === undefined ? [] : [[name, value] as const],
	);
}
