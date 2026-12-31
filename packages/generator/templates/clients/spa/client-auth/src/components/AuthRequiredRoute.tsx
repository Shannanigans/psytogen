import { urls } from "@{{name}}/backend/paths/{{client}}";
import { Navigate, Outlet } from "react-router";
import { authClient } from "../auth.ts";
// psytogen:guard-imports

export function AuthRequiredRoute() {
	const { data, isPending } = authClient.useSession();
	// psytogen:guards
	if (isPending) return null;
	if (data === null) return <Navigate to={urls.signIn()} replace />;
	return <Outlet />;
}
