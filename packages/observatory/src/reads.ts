import type {
	EvalPass,
	EvalPoint,
	EvalResultRead,
	EvalResultsRead,
	Manifest,
	SpendRead,
} from "@psytogen/mapper";
import type { FlowDiagram, FlowRow } from "./diagram.js";
import { flowDiagram, flowRow, flowsOf, servicesOf } from "./flow-layout.js";
import type {
	EndedState,
	HoldReason,
	RunningState,
	Standing,
} from "./frame.js";

export type Checkout = "here" | "elsewhere" | "gone";

export type DatabasePlace = {
	readonly host: string;
	readonly port: string;
	readonly name: string;
};

export type RootRead = { readonly root: string; readonly shown: string };

export type DatabaseRead =
	| { readonly database: "no journal" }
	| { readonly database: "none found"; readonly line: string }
	| {
			readonly database: "not answering";
			readonly at: DatabasePlace | null;
			readonly line: string;
	  }
	| {
			readonly database: "answering";
			readonly at: DatabasePlace;
			readonly live: boolean;
	  };

export type CountedRead = {
	readonly count: number;
	readonly more: boolean;
};

export type OpenCountsRead = Readonly<
	Record<Exclude<RunningState, EndedState>, CountedRead>
>;

export type FlowCountsRead = {
	readonly every: { readonly open: OpenCountsRead };
	readonly flows: readonly {
		readonly flow: string;
		readonly open: OpenCountsRead;
		readonly ended: CountedRead;
	}[];
	readonly next: string | null;
};

export type EndedCountsRead = Readonly<Record<EndedState, CountedRead>>;

export type HeldCountsRead = {
	readonly reasons: Readonly<Record<HoldReason, CountedRead>>;
	readonly none: CountedRead;
};

export type DueCountsRead = {
	readonly at: string;
	readonly overdue: CountedRead;
	readonly bins: readonly CountedRead[];
	readonly later: CountedRead;
	readonly firsts: readonly InstanceRow[];
};

export type KeptRead = {
	readonly seq: number;
	readonly kind: string;
	readonly payload: Readonly<Record<string, unknown>>;
	readonly recordedAt: string;
};

export type LifeRead = {
	readonly state: string;
	readonly how?: string;
	readonly failures: number;
	readonly failed?: KeptRead;
	readonly wait?: KeptRead;
	readonly step?: KeptRead;
	readonly attempt?: KeptRead;
	readonly attempted?: KeptRead;
	readonly hold?: KeptRead;
	readonly end?: KeptRead;
};

export type InstanceRow = {
	readonly id: string;
	readonly flow: string;
	readonly by?: string;
	readonly thread: string;
	readonly segment: number;
	readonly parent?: string;
	readonly startedAt: string;
	readonly version: string;
	readonly state: string;
	readonly head: number;
	readonly inbox: number;
	readonly due?: string;
	readonly life: LifeRead;
	readonly bounds: Readonly<Record<string, number>>;
	readonly stepAt?: string;
	readonly holdReason?: string;
	readonly acts: readonly string[];
};

export type ErasureRead = {
	readonly at: string;
	readonly person?: string;
	readonly by?: string;
	readonly words: string;
};

export type FactRead = KeptRead & {
	readonly entityId: string;
	readonly version: number;
	readonly erased?: ErasureRead;
};

export type LatestRead = FactRead & {
	readonly state: string | null;
};

export type MessageRead = FactRead & {
	readonly party: string | null;
	readonly signal: boolean;
};

export type SpanRead = {
	readonly id: string;
	readonly parent?: string;
	readonly seq: number;
	readonly name: string;
	readonly kind: "flow" | "step" | "wait";
	readonly start: string;
	readonly end?: string;
	readonly status?: { readonly error: string };
	readonly attributes: Readonly<Record<string, string | number | boolean>>;
	readonly events: readonly {
		readonly name: string;
		readonly seq: number;
		readonly time: string;
		readonly attributes: Readonly<Record<string, string | number | boolean>>;
	}[];
};

export type SegmentRead = Pick<
	InstanceRow,
	"id" | "segment" | "state" | "holdReason"
>;

export type DeliveryRead = {
	readonly instance: string | null;
	readonly next: {
		readonly seq: number;
		readonly state: string;
		readonly message: FactRead | null;
	} | null;
};

export type InboxRead = {
	readonly party: string;
	readonly head: number;
	readonly messages: readonly MessageRead[];
	readonly next: number | null;
	readonly delivery: DeliveryRead | null;
};

export type InstancePageRead = {
	readonly row: InstanceRow;
	readonly erased: ErasureRead | null;
	readonly agent: string | null;
	readonly facts: readonly FactRead[];
	readonly spans: readonly SpanRead[];
	readonly next: number | null;
	readonly segments: readonly SegmentRead[];
	readonly inbox: readonly FactRead[];
	readonly wrote: readonly {
		readonly party: string;
		readonly delivery: DeliveryRead | null;
	}[];
	readonly delivery: DeliveryRead | null;
};

export type CostRead = SpendRead & {
	readonly models: readonly (SpendRead & { readonly model: string })[];
	readonly more: boolean;
};

export type ChildrenRead = {
	readonly count: CountedRead & { readonly completed: number };
	readonly alone: CostRead;
	readonly withChildren: CostRead;
	readonly done: { readonly steps: readonly string[]; readonly more: boolean };
	readonly rows: readonly (InstanceRow & { readonly cost: CostRead })[];
	readonly next: string | null;
};

export type FamilyFactsRead =
	| PageRead<FactRead>
	| { readonly tooLarge: number };

export type OffersRead = {
	readonly reads: readonly string[];
	readonly acts: readonly string[];
	readonly by: string | null;
};

export type PageRead<R> = {
	readonly rows: readonly R[];
	readonly next: string | null;
};

export type UserRow = {
	readonly id: string;
	readonly role: string | null;
	readonly joined: string;
};

export type ProjectPage<R> = PageRead<R> & { readonly as: string | null };

export type UsersRead = ProjectPage<UserRow>;

export type AgentRow = {
	readonly id: string;
	readonly standing: Standing;
	readonly model: string;
	readonly role: string | null;
	readonly tools: readonly string[];
	readonly delegates: readonly string[];
	readonly callers: readonly string[];
	readonly by: string | null;
	readonly seq: number;
};

export type AgentsRead = ProjectPage<AgentRow>;

export type WorktreeDatabase =
	| { readonly named: "none" }
	| { readonly named: "not a URL" }
	| ({
			readonly named: "located";
			readonly shared: readonly string[];
	  } & DatabasePlace);

export type WorktreeRow = {
	readonly id: string;
	readonly name: string;
	readonly branch: string | null;
	readonly head: string | null;
	readonly checkout: Checkout;
	readonly locked: boolean;
	readonly database: WorktreeDatabase;
};

export type FlowsRead = {
	readonly mapped: number;
	readonly flows: readonly FlowRow[];
};

export type FlowRead = {
	readonly mapped: number;
	readonly row: FlowRow;
	readonly diagram: FlowDiagram;
};

export type FlowAnswers = {
	list(): FlowsRead;
	one(name: string): FlowRead | undefined;
};

export function flowAnswers(manifest: Manifest, mapped: number): FlowAnswers {
	const flows = flowsOf(manifest);
	const services = servicesOf(manifest);
	const rows = flows.map((flow) => flowRow(flow, services));
	const drawn = new Map<string, FlowRead>();
	return {
		list: () => ({ mapped, flows: rows }),
		one: (name) => {
			const kept = drawn.get(name);
			if (kept !== undefined) return kept;
			const at = flows.findIndex((f) => f.name === name);
			const flow = flows[at];
			const row = rows[at];
			if (flow === undefined || row === undefined) return undefined;
			const made = { mapped, row, diagram: flowDiagram(flow) };
			drawn.set(name, made);
			return made;
		},
	};
}

export type Cell = {
	readonly case: string;
	readonly point: string;
	readonly until?: string;
	readonly change: string;
};

export type EvalCaseRead = {
	readonly name: string;
	readonly outcome: boolean;
	readonly history: {
		readonly id: string;
		readonly by?: string;
		readonly count: number;
		readonly bytes: number;
		readonly last: {
			readonly seq: number;
			readonly kind: string;
			readonly payload: { readonly [key: string]: unknown };
		} | null;
		readonly state: string;
	} | null;
};

export type EvalEntry = {
	readonly name: string;
	readonly module: string;
	readonly eval: string;
	readonly flow: string;
	readonly cases: readonly EvalCaseRead[];
	readonly left: readonly { readonly case: string; readonly point: string }[];
	readonly cuts: readonly {
		readonly case: string;
		readonly point: string;
		readonly cutAt: number;
	}[];
	readonly points: readonly EvalPoint[] | null;
	readonly changes: readonly string[] | null;
	readonly pass: EvalPass | null;
	readonly pointsText: string | null;
	readonly passText: string | null;
	readonly cells: readonly Cell[];
	readonly refused: string | null;
	readonly unaccepted: boolean;
	readonly committed: null | "unreadable" | EvalResultsRead;
	readonly directory: string;
	readonly resultFile: string;
	readonly resultSeen: string;
	readonly runFiles: number;
};

export type EvalListed = EvalEntry & {
	readonly commit: CommitRead | null | "no repository";
};

export type CommitRead = {
	readonly id: string;
	readonly at: string;
	readonly changed: boolean;
	readonly shallow: boolean;
};

export type EvalsRead = {
	readonly runs: string;
	readonly caseName: { readonly pattern: string; readonly rule: string };
	readonly outcome: {
		readonly most: number;
		readonly refused: string;
		readonly rule: string;
	};
	readonly evals: readonly EvalListed[];
};

export type InstanceHistoryRead = {
	readonly id: string;
	readonly head: number;
	readonly facts: number;
	readonly entities: number;
	readonly bytes: number;
	readonly words: readonly {
		readonly party: string;
		readonly messages: number;
		readonly answers: number;
	}[];
};

export type HistoryRead = {
	readonly file: string;
	readonly case: string;
	readonly outcome: { readonly words: string; readonly cut: boolean } | null;
	readonly read:
		| null
		| "unreadable"
		| { readonly refused: string }
		| {
				readonly id: string;
				readonly count: number;
				readonly others: number;
				readonly facts: readonly FactRead[];
				readonly next: number | null;
		  };
};

export type ReplayedRead = {
	readonly run: string;
	readonly read:
		| "unreadable"
		| { readonly kept: false }
		| {
				readonly kept: true;
				readonly count: number;
				readonly last: number | null;
				readonly facts: readonly KeptRead[];
				readonly person:
					| {
							readonly model: true;
							readonly sight: "informed" | "blind";
					  }
					| { readonly model: false };
				readonly answers: readonly {
					readonly seq: number;
					readonly by: "recording" | "person";
				}[];
				readonly answered: {
					readonly recording: number;
					readonly person: number;
					readonly first: number | null;
				};
		  };
};

export type EvalRead = EvalEntry & {
	readonly history: HistoryRead;
	readonly replayed?: ReplayedRead;
};

export type EvalRunRead = {
	readonly eval: string;
	readonly flow: string;
	readonly case: string;
	readonly point: string;
	readonly change: string;
	readonly started: string;
	readonly ended?: string;
	readonly error?: string;
	readonly file: string;
	readonly seen: string;
	readonly state: string;
	readonly took?: number;
	readonly result?: EvalResultRead;
	readonly agrees?: boolean;
	readonly differs?: string;
};

export type EvalRunsRead = {
	readonly rows: readonly EvalRunRead[];
	readonly next: string | null;
	readonly unreadable: readonly string[];
};
