import { type FormEvent, useCallback, useEffect, useState } from "react";
import { problemOf } from "./live.ts";
import { trpc } from "./trpc.ts";

type Waiting = Awaited<ReturnType<typeof trpc.auth.waiting.query>>;

type Asked = Waiting["requests"][number];

function shown(value: unknown): string {
	return typeof value === "string" ? value : JSON.stringify(value);
}

export function counted(count: Waiting["count"]): string {
	return count.more ? `${count.count} or more` : String(count.count);
}

function WaitingItem({
	request,
	answered,
}: {
	request: Asked;
	answered: (granted: boolean, reason: string) => void;
}) {
	const [reason, setReason] = useState("");
	const input: [string, unknown][] =
		typeof request.call.input === "object" && request.call.input !== null
			? Object.entries(request.call.input)
			: [["input", request.call.input]];
	const decline = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		answered(false, reason);
	};
	return (
		<article aria-label={`request to call ${request.call.name}`}>
			<p>
				The agent asks to call {request.call.name} for {request.for}, from the
				flow {request.flow}, since{" "}
				<time dateTime={request.since}>
					{new Date(request.since).toLocaleString()}
				</time>
			</p>
			<p>The agent's words: {request.why}</p>
			<dl>
				{input.map(([key, value]) => (
					<div key={key}>
						<dt>{key}</dt>
						<dd>{shown(value)}</dd>
					</div>
				))}
			</dl>
			<p>
				{request.notified
					? "You were notified of it."
					: "You were not notified: it is listed because its rule names you or your role."}
			</p>
			<form onSubmit={decline}>
				<button type="button" onClick={() => answered(true, "")}>
					Grant
				</button>
				<label>
					Your reason, if you decline
					<input
						value={reason}
						onChange={(event) => setReason(event.target.value)}
					/>
				</label>
				<button type="submit">Decline</button>
			</form>
		</article>
	);
}

export function WaitingPanel({ onAnswered }: { onAnswered: () => void }) {
	const [waiting, setWaiting] = useState<Waiting>();
	const [problem, setProblem] = useState<string>();
	const failed = (error: unknown) => setProblem(problemOf(error));
	const load = useCallback(() => {
		trpc.auth.waiting.query({}).then(setWaiting, (error: unknown) => {
			setProblem(problemOf(error));
		});
	}, []);
	useEffect(load, [load]);
	const before = waiting?.next ?? undefined;
	const older = () => {
		if (before === undefined) return;
		setProblem(undefined);
		trpc.auth.waiting.query({ before }).then(
			(page) =>
				setWaiting((held) => ({
					...page,
					requests: [...(held?.requests ?? []), ...page.requests],
				})),
			failed,
		);
	};
	const answer = (request: string) => (granted: boolean, reason: string) => {
		setProblem(undefined);
		const again = () => {
			load();
			onAnswered();
		};
		trpc.auth.answer
			.mutate({ request, granted, reason })
			.then(again, (error: unknown) => {
				failed(error);
				again();
			});
	};
	return (
		<section>
			<h2>
				What waits for your answer:{" "}
				{waiting === undefined ? "0" : counted(waiting.count)}
			</h2>
			{waiting?.requests.length === 0 ? (
				<p>Nothing waits for your answer.</p>
			) : null}
			<ol>
				{waiting?.requests.map((request) => (
					<li key={request.request}>
						<WaitingItem request={request} answered={answer(request.request)} />
					</li>
				))}
			</ol>
			{before === undefined ? null : (
				<button type="button" onClick={older}>
					Show older requests
				</button>
			)}
			{problem === undefined ? null : <p role="alert">{problem}</p>}
		</section>
	);
}
