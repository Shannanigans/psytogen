import { type MiddlewareFunction, Outlet, redirect } from "react-router";
import { urls } from "../../../backend/src/paths/site.ts";
import { sessionContext } from "../context.ts";

export const middleware: MiddlewareFunction[] = [
	({ context }) => {
		if (context.get(sessionContext) === null) throw redirect(urls.signIn());
	},
];

export function loader() {
	return null;
}

export default function AuthRequiredRoute() {
	return <Outlet />;
}
