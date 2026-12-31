import { type FormEvent, useCallback, useEffect, useState } from "react";
import { erasedOn } from "./chat.ts";
import { problemOf } from "./live.ts";
import { trpc } from "./trpc.ts";
import { WaitingPanel } from "./WaitingPanel.tsx";

type Inbox = Awaited<ReturnType<typeof trpc.auth.inbox.query>>;

export function said(payload: unknown): string {
	const text = (payload as { text?: unknown } | null)?.text;
	return typeof text === "string" ? text : JSON.stringify(payload);
}

export function line(message: Inbox["messages"][number]): string {
	const from = message.from ?? "nobody";
	const request = (message.payload as { request?: unknown } | null)?.request;
	if (message.name !== "request" || typeof request !== "string") {
		if (message.erased === undefined)
			return `${from}: ${said(message.payload)}`;
		const { text } = (message.payload ?? {}) as { text?: unknown };
		const erased = erasedOn("This message", message.erased);
		return [`${from}:`, text, erased].filter(Boolean).join(" ");
	}
	const asked = `${from} asks for your answer to ${request}`;
	if (message.outcome === undefined) return asked;
	const { said: state, by, reason } = message.outcome;
	const who = by === null ? "" : ` by ${by}`;
	const why = reason === null || reason === "" ? "" : `: ${reason}`;
	return `${asked}: the request ${state}${who}${why}`;
}

export function InboxPanel({ agent }: { agent: string | undefined }) {
	const [inbox, setInbox] = useState<Inbox>();
	const [text, setText] = useState("");
	const [problem, setProblem] = useState<string>();
	const failed = (error: unknown) => setProblem(problemOf(error));
	const load = useCallback(() => {
		trpc.auth.inbox.query({}).then(setInbox, (error: unknown) => {
			setProblem(problemOf(error));
		});
	}, []);
	useEffect(load, [load]);
	const markRead = (upTo: number) => {
		setProblem(undefined);
		trpc.auth.markRead.mutate({ upTo }).then(load, failed);
	};
	const send = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (agent === undefined) return;
		setProblem(undefined);
		trpc.agent.send
			.mutate({ id: agent, payload: { text } })
			.then(() => setText(""), failed);
	};
	return (
		<aside>
			<WaitingPanel onAnswered={load} />
			<section>
				<h2>Your inbox</h2>
				<p>{inbox?.unread ?? 0} unread</p>
				<ol>
					{inbox?.messages.map((message) => (
						<li key={message.seq}>
							{line(message)}
							{message.seq > inbox.readUpTo ? (
								<button type="button" onClick={() => markRead(message.seq)}>
									Mark read up to here
								</button>
							) : null}
						</li>
					))}
				</ol>
				{agent === undefined ? null : (
					<form onSubmit={send}>
						<label>
							A message to the agent {agent} itself, not to this conversation
							<textarea
								value={text}
								onChange={(event) => setText(event.target.value)}
							/>
						</label>
						<button type="submit">Send to {agent}</button>
					</form>
				)}
				{problem === undefined ? null : <p role="alert">{problem}</p>}
			</section>
		</aside>
	);
}
