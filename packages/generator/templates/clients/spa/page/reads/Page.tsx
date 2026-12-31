import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { type Handlers, problemOf, type Trouble, useReload } from "../live.ts";
import { trpc } from "../trpc.ts";

const entity = trpc.{{key}};

type Seen = { id: string };

type Answer = { state: unknown; seq: number };

export function {{Name}}Page() {
	const { id = "" } = useParams();
	const [answer, setAnswer] = useState<Answer>();
	const [problem, setProblem] = useState<string>();
	const [trouble, setTrouble] = useState<Trouble>();
	const latest = useRef(0);
	const load = useCallback(() => {
		latest.current += 1;
		const mine = latest.current;
		entity.get.query({ id }).then(
			(read) => {
				if (latest.current !== mine) return;
				setProblem(undefined);
				setAnswer(read);
			},
			(error: unknown) => {
				if (latest.current !== mine) return;
				setAnswer(undefined);
				setProblem(problemOf(error));
			},
		);
	}, [id]);
	useEffect(() => {
		load();
		return () => {
			latest.current += 1;
		};
	}, [load]);
	const seq = answer?.seq;
	const subscribe = useCallback(
		(handlers: Handlers<Seen>) =>
			seq === undefined
				? { unsubscribe: () => {} }
				: entity.follow.subscribe({ id, after: seq }, handlers),
		[id, seq],
	);
	useReload(subscribe, load, setTrouble);
	return (
		<main>
			<h1>{{Name}}</h1>
			{problem !== undefined ? (
				<p id="problem">{problem}</p>
			) : answer === undefined ? (
				<p>loading</p>
			) : (
				<>
					<pre id="state">{JSON.stringify(answer.state, null, 2)}</pre>
					<p id="seq">seq {answer.seq}</p>
				</>
			)}
			{trouble === undefined ? null : <p role="alert">{trouble.words}</p>}
		</main>
	);
}
