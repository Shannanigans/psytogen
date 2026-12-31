import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import { urls } from "@{{name}}/backend/paths/{{client}}";
import { takenIn } from "./terms.ts";
import { trpc } from "./trpc.ts";

export function useTermsAsked(signedIn: boolean): void {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const asks = signedIn && pathname !== urls.accept();
	useEffect(() => {
		if (!asks) return;
		trpc.acceptance.owed.query({}).then(
			(asked) => {
				const to = takenIn(asked, window.location, document.cookie);
				if (to !== undefined) navigate(to, { replace: true });
			},
			() => undefined,
		);
	}, [asks, navigate]);
}
