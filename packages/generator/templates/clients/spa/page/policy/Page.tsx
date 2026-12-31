import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { problemOf } from "../live.ts";
import {
	PolicyDocument,
	type PolicyRead,
	versionAsked,
} from "../PolicyDocument.tsx";
import { trpc } from "../trpc.ts";

export function {{Name}}Page() {
	const [query] = useSearchParams();
	const version = versionAsked(query);
	const [policy, setPolicy] = useState<PolicyRead>();
	const [problem, setProblem] = useState<string>();
	useEffect(() => {
		let left = false;
		const asked = { name: "{{policy}}", version };
		trpc.policies.read.query(asked).then(
			(read) => {
				if (left) return;
				setProblem(undefined);
				setPolicy(read);
			},
			(error: unknown) => {
				if (left) return;
				setPolicy(undefined);
				setProblem(problemOf(error));
			},
		);
		return () => {
			left = true;
		};
	}, [version]);
	return (
		<main>
			<h1>{{Name}}</h1>
			{problem !== undefined ? (
				<p id="problem">{problem}</p>
			) : policy === undefined ? (
				<p>loading</p>
			) : (
				<PolicyDocument policy={policy} />
			)}
		</main>
	);
}
