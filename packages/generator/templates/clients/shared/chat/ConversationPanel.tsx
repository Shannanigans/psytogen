import { useEffect, useMemo, useState } from "react";
import { type ChatFlow, ChatPanel, type Upload } from "./ChatPanel.tsx";
import type { ChatFrom } from "./chat.ts";
import { InboxPanel } from "./InboxPanel.tsx";
import { problemOf } from "./live.ts";
import { trpc } from "./trpc.ts";
// psytogen:imports

export type AgentTypeFlow = Omit<ChatFlow, "start"> & {
	start: {
		mutate(input: { agent: string; from: ChatFrom }): Promise<{ id: string }>;
	};
};

type Available = Awaited<ReturnType<typeof trpc.agent.available.query>>;

const KEPT: { readonly upload?: Upload } = {
	// psytogen:files
};

/** The same words whether no agent exists or none answers this person. */
export const NO_AGENT =
	"No agent here talks with you, so no conversation can be started. The people who run this site can change that.";

export function ConversationPanel({
	title,
	id,
	page,
	flow,
}: {
	title: string;
	id: string;
	page: string;
	flow: AgentTypeFlow;
}) {
	const [agents, setAgents] = useState<Available>();
	const [chosen, setChosen] = useState<string>();
	const [problem, setProblem] = useState<string>();
	useEffect(() => {
		trpc.agent.available.query({}).then(setAgents, (error: unknown) => {
			setProblem(problemOf(error));
		});
	}, []);
	const agent =
		agents?.items.find((each) => each.id === chosen) ?? agents?.items[0];
	const talking = agent?.id;
	const chat = useMemo<ChatFlow>(() => {
		const { start, ...rest } = flow;
		if (talking === undefined) return rest;
		return {
			...rest,
			start: { mutate: ({ from }) => start.mutate({ agent: talking, from }) },
		};
	}, [flow, talking]);
	const several = agents !== undefined && agents.items.length > 1;
	return (
		<>
			<ChatPanel
				title={title}
				id={id}
				page={page}
				flow={chat}
				conversation
				upload={KEPT.upload}
			>
				{agents?.items.length === 0 ? <p>{NO_AGENT}</p> : null}
				{several ? (
					<label>
						The agent you talk with
						<select
							value={talking}
							onChange={(event) => setChosen(event.target.value)}
						>
							{agents.items.map((each) => (
								<option key={each.id} value={each.id}>
									{each.id}
								</option>
							))}
						</select>
					</label>
				) : null}
				{problem === undefined ? null : <p role="alert">{problem}</p>}
			</ChatPanel>
			<InboxPanel agent={agent?.running ? agent.id : undefined} />
		</>
	);
}
