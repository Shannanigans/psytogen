import { urls } from "@{{name}}/backend/paths/{{client}}";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { type Asked, AskedPolicies } from "../AskedPolicies.tsx";
import { authClient } from "../auth.ts";
import { nextOf, onwards } from "../terms.ts";
import { trpc } from "../trpc.ts";

export function AcceptPage() {
	const navigate = useNavigate();
	const [query] = useSearchParams();
	const [asked, setAsked] = useState<readonly Asked[]>();
	const [unread, setUnread] = useState(false);
	const read = useCallback(
		() =>
			void trpc.acceptance.owed.query({}).then(
				({ owed }) => {
					const to = onwards(owed, query);
					if (to === undefined) setAsked(owed);
					else navigate(to, { replace: true });
				},
				() => setUnread(true),
			),
		[query, navigate],
	);
	useEffect(read, [read]);
	if (asked === undefined) {
		return (
			<main>
				<h1>Before you go on</h1>
				{unread ? (
					<p role="alert">
						What you are asked could not be read. Load the page again.
					</p>
				) : (
					<p>loading</p>
				)}
			</main>
		);
	}
	return (
		<AskedPolicies
			asked={asked}
			onward={nextOf(query)}
			onAnswered={() => navigate(nextOf(query), { replace: true })}
			onRefused={read}
			signOut={() => authClient.signOut()}
			onSignedOut={() => navigate(urls.signIn())}
		/>
	);
}
