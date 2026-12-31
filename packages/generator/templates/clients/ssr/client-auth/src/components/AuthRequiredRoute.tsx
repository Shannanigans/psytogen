import { urls } from "@{{name}}/backend/paths/{{client}}";
import { type MiddlewareFunction, Outlet, redirect } from "react-router";
import { sessionContext } from "../context.ts";
// psytogen:guard-imports

export const middleware: MiddlewareFunction[] = [
	({ context }) => {
		if (context.get(sessionContext) === null) throw redirect(urls.signIn());
	},
	// psytogen:guards
];

/** Empty, and needed: with it a client navigation asks the server, which runs the middleware. */
export function loader() {
	return null;
}

export default function AuthRequiredRoute() {
	return <Outlet />;
}
