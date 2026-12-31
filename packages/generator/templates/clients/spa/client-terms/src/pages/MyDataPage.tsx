import { useCallback, useEffect, useState } from "react";
import { MyData, type Standing } from "../MyData.tsx";
import { trpc } from "../trpc.ts";

export function MyDataPage() {
	const [standing, setStanding] = useState<Standing>();
	const [unread, setUnread] = useState(false);
	const read = useCallback(
		() =>
			void Promise.all([
				trpc.acceptance.owed.query({}),
				trpc.erasure.asked.query({}),
			]).then(
				([{ policies, owed }, request]) =>
					setStanding({ policies, owed, request }),
				() => setUnread(true),
			),
		[],
	);
	useEffect(read, [read]);
	if (standing === undefined || unread) {
		return (
			<main>
				<h1>My data</h1>
				{unread ? (
					<p role="alert">
						What this page shows could not be read. Load the page again.
					</p>
				) : (
					<p>loading</p>
				)}
			</main>
		);
	}
	return <MyData standing={standing} onChanged={read} />;
}
