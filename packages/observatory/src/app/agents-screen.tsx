import { useNavigate } from "react-router";
import type { FlowOffer, FlowRow } from "../diagram.js";
import { type ActOn, AGENTS_A_PAGE } from "../frame.js";
import { type Answered, inner, readOf } from "../reading.js";
import type {
	AgentRow,
	ChildrenRead,
	FlowsRead,
	InboxRead,
	InstanceRow,
} from "../reads.js";
import { instanceAddress, queryOf, screenAddress } from "./addresses.js";
import { useActs } from "./frame.js";
import { markOf, spendWords } from "./instances.js";
import { Inbox, Pairs, stateClass } from "./instances-screen.js";
import { useInstancesView } from "./instances-view.js";
import { ProjectList, useProjectPage } from "./parties.js";
import { useEvents, useRead } from "./served.js";
import { useToast } from "./toast.js";

type FlowAt = { readonly party: string; readonly row: InstanceRow | null };

const partyOf = (agent: Pick<AgentRow, "id">): string => `agent:${agent.id}`;

const agentTypeOf = (
	agentTypes: readonly FlowRow[],
	row: InstanceRow | null | undefined,
): FlowRow | undefined =>
	row == null
		? undefined
		: agentTypes.find((agentType) => agentType.name === row.flow);

const notifiesOf = (agentType: FlowRow): number | undefined =>
	agentType.waits.find((wait) => wait.notifies !== undefined)?.notifies;

const requestTo = (tool: FlowOffer): string =>
	tool.answers === undefined
		? "a request: who may answer is not read"
		: `a request to ${tool.answers}`;

export const offerWords = (
	tool: FlowOffer,
	configured: readonly string[] | undefined,
	notifies?: number | undefined,
): { readonly offered: boolean; readonly words: string } =>
	tool.always
		? {
				offered: true,
				words: `the agent type's own: every start offers it${notifies === undefined ? "" : `; a request notifies whom the agent names, at most ${notifies} people`}`,
			}
		: configured !== undefined && !configured.includes(tool.tool)
			? { offered: false, words: "not in its configuration: never offered" }
			: {
					offered: true,
					words: tool.approval
						? requestTo(tool)
						: configured === undefined
							? `a call its rule refuses may be asked for: ${requestTo(tool)}`
							: "in its configuration",
				};

export function OfferLine({
	tool,
	configured,
	notifies,
}: {
	tool: FlowOffer;
	configured: readonly string[] | undefined;
	notifies?: number | undefined;
}) {
	const { offered, words } = offerWords(tool, configured, notifies);
	return (
		<div className={offered ? "offer" : "offer lowv"}>
			<div className="offer-head">
				<span className="v" title={tool.name}>
					{tool.name}
				</span>
				{tool.approval && offered && <span className="asks">asks</span>}
				{tool.rule !== undefined && (
					<span className="offer-rule" title={tool.rule}>
						{tool.rule}
					</span>
				)}
			</div>
			<div className="offer-words">{words}</div>
		</div>
	);
}

const flowWords = (row: InstanceRow): string =>
	row.holdReason === undefined ? row.state : `${row.state}: ${row.holdReason}`;

export function AgentsScreen() {
	const navigate = useNavigate();
	const { changes } = useEvents();
	const { setLatest, setParty } = useInstancesView();
	const { toast, say } = useToast();
	const paging = useProjectPage<AgentRow>("agents");
	const { where, tick, answering, listed, rows, chosen: agent } = paging;
	const agentTypes = (
		readOf(useRead<FlowsRead>(where, changes, ["flows"]))?.flows ?? []
	).filter((flow) => flow.agentType);
	const flows = readOf(
		inner(
			useRead<Answered<readonly FlowAt[]>>(
				where,
				answering && rows.length > 0 ? tick : -1,
				rows.length === 0 ? undefined : ["flowsAt"],
				queryOf({ parties: JSON.stringify(rows.map(partyOf)) }),
			),
		),
	);
	const flowOf = (row: AgentRow): InstanceRow | null | undefined =>
		flows?.find((each) => each.party === partyOf(row))?.row;
	const party = agent === undefined ? undefined : partyOf(agent);
	const itsFlow = agent === undefined ? undefined : flowOf(agent);
	const agentType = agentTypeOf(agentTypes, itsFlow);
	const inbox = inner(
		useRead<Answered<InboxRead>>(
			where,
			answering && party !== undefined ? tick : -1,
			party === undefined ? undefined : ["inbox"],
			queryOf({ party, limit: "20" }),
		),
	);
	const spent = readOf(
		inner(
			useRead<Answered<ChildrenRead | null>>(
				where,
				answering && itsFlow != null ? tick : -1,
				itsFlow == null ? undefined : ["children"],
				queryOf({ id: itsFlow?.id }),
			),
		),
	);
	const toParty = (to: string) => {
		setParty(to);
		setLatest("messages");
		navigate(screenAddress(where, "instances"));
	};
	const acts: Record<ActOn<"agents">, (press: string) => void> = {
		"agent-up": paging.up,
		"agent-down": paging.down,
		"agent-flow": () => {
			if (itsFlow == null) return;
			navigate(instanceAddress(where, itsFlow.id));
		},
		"agent-messages": () => {
			if (party !== undefined) toParty(party);
		},
		"copy-agent": () => {
			if (party === undefined) return;
			navigator.clipboard?.writeText(party).then(
				() => say(`copied ${party}`),
				() => say("the id could not be copied"),
			);
		},
	};
	useActs(acts);

	return (
		<main className="screen agents-screen" aria-label="the agents">
			<section className="pane agent-types" aria-label="the agent types">
				<div className="pane-head">
					<span className="title">Agent types</span>
					<span className="meta">from the map</span>
				</div>
				<div className="pane-body">
					{agentTypes.length === 0 ? (
						<div className="note-line">The map draws no agent type.</div>
					) : (
						agentTypes.map((each) => (
							<div
								key={each.name}
								className={
									each.name === agentType?.name
										? "agent-type-card sel"
										: "agent-type-card"
								}
							>
								<div className="v">
									{each.name}
									{each.version !== undefined && (
										<span className="dimv"> v{each.version}</span>
									)}
								</div>
								<div className="dimv">
									acts for {each.actsFor ?? "–"} · offers{" "}
									{each.offers?.length ?? 0}
								</div>
							</div>
						))
					)}
				</div>
			</section>
			<div className="run-mid">
				<ProjectList
					paging={paging}
					title="Agents"
					order="by id"
					lists="agents"
					cols="agent-cols"
					head={
						<>
							<span />
							<span>id</span>
							<span>agent type</span>
							<span>acts for</span>
							<span>role</span>
							<span>state</span>
							<span>its flow</span>
							<span className="num">inbox</span>
						</>
					}
					cells={(row) => {
						const at = flowOf(row);
						return (
							<>
								<span className={at == null ? "mk" : stateClass(at.state)}>
									{at == null ? "" : markOf(at.state)}
								</span>
								<span className="v">{row.id}</span>
								<span className={at == null ? "lowv" : undefined}>
									{at?.flow ?? "–"}
								</span>
								<span className={at == null ? "lowv" : undefined}>
									{agentTypeOf(agentTypes, at)?.actsFor ?? "–"}
								</span>
								<span className={row.role === null ? "lowv" : undefined}>
									{row.role ?? "none"}
								</span>
								<span className={`standing st-${row.standing}`}>
									{row.standing}
								</span>
								<span className={at == null ? "lowv" : stateClass(at.state)}>
									{at?.state ?? "–"}
								</span>
								<span className="num">{at?.inbox ?? "–"}</span>
							</>
						);
					}}
					rowClass={(row) =>
						flowOf(row)?.state === "held"
							? "wash"
							: row.standing === "retired"
								? "low"
								: undefined
					}
					empty={
						<div className="empty-state">
							<h2>No agent is recorded</h2>
							<p>
								An agent is data an admin records, never code: the Agent
								module's <span className="v">configure</span>, offered as{" "}
								<span className="v">agent.configure</span>. Once one is recorded
								it is listed here with its standing, the agent type its flow
								runs and what it is offered.
							</p>
							<p>
								The agent types on the left are read from the map: an agent type
								runs an agent once one is recorded.
							</p>
						</div>
					}
					none="nothing recorded"
					after="No agent after these."
					holds={`a page holds ${AGENTS_A_PAGE}, by id`}
					pages={["‹ before", "after ›"]}
				/>
				{listed !== undefined && agent === undefined && (
					<section className="pane run-one" aria-label="the agent chosen">
						<div className="note-line">no agent to choose</div>
					</section>
				)}
				{agent !== undefined && party !== undefined && (
					<section className="pane run-one" aria-label="the agent chosen">
						<div className="card-main">
							<div className="card-id" title={party}>
								{itsFlow != null && (
									<span className={stateClass(itsFlow.state)}>
										{markOf(itsFlow.state)}{" "}
									</span>
								)}
								{party}
							</div>
							<div className="card-sub">
								{agent.standing}
								{itsFlow == null
									? " · no flow at its id"
									: ` · ${itsFlow.flow} v${itsFlow.version}`}
								{agentType?.actsFor === undefined
									? ""
									: ` · acts for ${agentType.actsFor}`}{" "}
								· role {agent.role ?? "none"}
							</div>
							{itsFlow?.state === "held" && (
								<div className="card-sub red">
									its flow is held
									{itsFlow.holdReason === undefined
										? ""
										: `: ${itsFlow.holdReason}`}
								</div>
							)}
							<div className="card-chips">
								{[
									`model ${agent.model}`,
									...(agent.callers.length > 0
										? [`callers ${agent.callers.join(", ")}`]
										: []),
									...(agent.delegates.length > 0
										? [`delegates ${agent.delegates.join(", ")}`]
										: []),
								].map((chip) => (
									<span key={chip} className="chip" title={chip}>
										{chip}
									</span>
								))}
							</div>
						</div>
						<Pairs
							cut
							pairs={[
								[
									"by",
									`${agent.by === null ? "nobody recorded" : `user:${agent.by}`} · seq ${agent.seq}`,
								],
								[
									"its flow",
									itsFlow == null
										? `none at ${party}`
										: `${itsFlow.id} · ${flowWords(itsFlow)}`,
								],
								[
									"head · inbox",
									itsFlow == null ? "–" : `${itsFlow.head} · ${itsFlow.inbox}`,
								],
								[
									"spend",
									itsFlow == null
										? "its flow's: none"
										: spent == null
											? "–"
											: `${spendWords(spent.withChildren, spent.withChildren.more)} · this segment`,
								],
							]}
						/>
						<div className="card-acts">
							<button
								type="button"
								className="press"
								disabled={itsFlow == null}
								onClick={() => acts["agent-flow"]("enter")}
							>
								<kbd>⏎</kbd> its flow
							</button>
							<button
								type="button"
								className="press"
								onClick={() => acts["agent-messages"]("m")}
							>
								<kbd>m</kbd> messages
							</button>
							<button
								type="button"
								className="press"
								onClick={() => acts["copy-agent"]("y")}
							>
								<kbd>y</kbd> copy id
							</button>
						</div>
					</section>
				)}
			</div>
			<div className="run-side">
				<section className="pane agent-offered" aria-label="what it is offered">
					<div className="pane-head">
						<span className="title">Offered</span>
						<span className="meta">
							{agentType === undefined
								? "its agent type's tools"
								: `${agentType.name}'s tools`}
						</span>
					</div>
					<div className="pane-body">
						{agent === undefined ? (
							<div className="note-line">nothing offered: no agent</div>
						) : itsFlow == null ? (
							<div className="note-line">
								No flow runs at {party}: each conversation's agent type offers
								its own tools, those its configuration names.
							</div>
						) : agentType === undefined ? (
							<div className="note-line">
								The map draws no agent type {itsFlow.flow}, so its tools are not
								read.
							</div>
						) : (
							<>
								<div className="note-line">
									Offered where its configuration names it. Each call runs for{" "}
									{agentType.actsFor === "itself"
										? `itself, role ${agent.role ?? "none"}`
										: "the person it acts for"}
									, under the tool's rule; a call its rule refuses it may ask
									for. <span className="asks">asks</span> every call waits for a
									person.
								</div>
								{(agentType.offers ?? []).map((tool) => (
									<OfferLine
										key={tool.name}
										tool={tool}
										configured={agent.tools}
										notifies={notifiesOf(agentType)}
									/>
								))}
							</>
						)}
					</div>
				</section>
				<section className="pane run-latest" aria-label="its inbox">
					<div className="pane-head">
						<span className="title">Inbox</span>
						<span className="meta">
							{party === undefined ? "no agent" : `${party} · newest first`}
						</span>
					</div>
					{party === undefined ? (
						<div className="pane-body">
							<div className="note-line">no inbox: no agent</div>
						</div>
					) : (
						<Inbox reading={inbox} choose={toParty} />
					)}
				</section>
			</div>
			{toast}
		</main>
	);
}
