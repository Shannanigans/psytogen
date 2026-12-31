import { createAuthClient } from "better-auth/react";
import { reached } from "./live.ts";
// psytogen:auth-client-imports

export const authClient = createAuthClient({
	fetchOptions: {
		customFetchImpl: (url, init) =>
			reached(fetch(url, init)).catch(({ message }: Error) =>
				Response.json({ message }, { status: 503 }),
			),
		// psytogen:auth-client
	},
});
